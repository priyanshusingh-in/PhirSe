// Stage 2 of a campaign (spec 9.2): claim one recipient, send, record. A claimed row is never sent twice.
import { CAFE_COOLDOWN_DAYS, GLOBAL_COOLDOWN_DAYS, NETWORK_COOLDOWN_DAYS } from '@phirse/shared';
import { and, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { canServe } from '../cafe';
import { decrypt, optOutToken, parseKeyRing } from '../crypto';
import type { Db } from '../db/client';
import { campaignRecipients, campaigns, players, tenantPlayers } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { loadPlatformStatus } from '../platform';
import { createProviders } from '../providers';
import { SendError } from '../providers/types';
import { lockTenant } from '../wallet';
import { enqueue, type CampaignMessage } from './queue';
import { completeIfDone, refundRecipient, type CampaignRow, type TemplateVars } from './store';

export const DEAD_LETTER_QUEUE = 'phirse-campaigns-dlq';
/** A claim older than this was interrupted: it may or may not have been sent, so it is refunded, not resent. */
const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;
const STUCK_MS = 60 * 60 * 1000;

const within = (at: Date | null, days: number, now: Date) =>
  at !== null && at.getTime() >= now.getTime() - days * 24 * 60 * 60 * 1000;

async function campaignOf(db: Db, recipientId: string) {
  const [found] = await db
    .select({ campaign: campaigns, playerId: campaignRecipients.playerId })
    .from(campaignRecipients)
    .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
    .where(eq(campaignRecipients.id, recipientId));
  return found;
}

/** End a waiting recipient without sending, and give the money back. */
async function drop(db: Db, campaign: CampaignRow, recipientId: string, status: 'FAILED' | 'SKIPPED_COOLDOWN', code: string) {
  await db.transaction(async (tx) => {
    await lockTenant(tx, campaign.tenantId);
    const [changed] = await tx
      .update(campaignRecipients)
      .set({ status, errorCode: code, updatedAt: new Date() })
      .where(and(eq(campaignRecipients.id, recipientId), eq(campaignRecipients.status, 'QUEUED')))
      .returning({ id: campaignRecipients.id });
    if (changed) await refundRecipient(tx, campaign, recipientId);
  });
  await completeIfDone(db, campaign.id);
}

/**
 * Take one recipient for sending. Consent, opt-out, erasure, plan and pauses are all checked again here, and the
 * pauses start before the call to Meta, so that two campaigns cannot reach the same person.
 */
async function claim(db: Db, campaign: CampaignRow, playerId: string, recipientId: string) {
  const network = campaign.scope === 'NETWORK_ALL';
  return db.transaction(async (tx) => {
    const tenant = await lockTenant(tx, campaign.tenantId);
    const [player] = await tx.select().from(players).where(eq(players.id, playerId)).for('update');
    const [recipient] = await tx.select().from(campaignRecipients).where(eq(campaignRecipients.id, recipientId)).for('update');
    if (!player || !recipient || recipient.status !== 'QUEUED' || recipient.claimedAt !== null) return null;
    const rows = await tx.select().from(tenantPlayers).where(eq(tenantPlayers.playerId, playerId));
    const own = rows.find((row) => row.tenantId === campaign.tenantId);
    const now = new Date();

    let skip: string | null = null;
    if (!canServe(tenant, now)) skip = 'CAFE_UNAVAILABLE';
    else if (player.globalOptOut || player.erasedAt !== null) skip = 'OPTED_OUT';
    else if (!(network ? rows.some((row) => row.consentNetworkMarketing) : own?.consentCafeMarketing)) skip = 'NO_CONSENT';
    else if (
      within(player.lastBlastedAt, GLOBAL_COOLDOWN_DAYS, now) ||
      within(own?.lastBlastedByTenantAt ?? null, CAFE_COOLDOWN_DAYS, now) ||
      (network && within(player.lastNetworkBlastAt, NETWORK_COOLDOWN_DAYS, now))
    ) {
      skip = 'COOLDOWN';
    }
    if (skip !== null) {
      await tx
        .update(campaignRecipients)
        .set({ status: 'SKIPPED_COOLDOWN', errorCode: skip, updatedAt: now })
        .where(eq(campaignRecipients.id, recipientId));
      await refundRecipient(tx, campaign, recipientId);
      return null;
    }

    await tx.update(campaignRecipients).set({ claimedAt: now, updatedAt: now }).where(eq(campaignRecipients.id, recipientId));
    await tx
      .update(players)
      .set({ lastBlastedAt: now, ...(network ? { lastNetworkBlastAt: now } : {}) })
      .where(eq(players.id, playerId));
    const ownRow = and(eq(tenantPlayers.tenantId, campaign.tenantId), eq(tenantPlayers.playerId, playerId));
    await tx.update(tenantPlayers).set({ lastBlastedByTenantAt: now }).where(ownRow);
    await tx
      .update(campaigns)
      .set({ status: 'SENDING' })
      .where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, 'QUEUED')));

    /** Meta refused for now: undo the claim and the pauses it started, or the retry would skip itself. */
    const release = () =>
      db.transaction(async (undo) => {
        await lockTenant(undo, campaign.tenantId);
        await undo
          .update(players)
          .set({ lastBlastedAt: player.lastBlastedAt, lastNetworkBlastAt: player.lastNetworkBlastAt })
          .where(eq(players.id, playerId));
        await undo.update(tenantPlayers).set({ lastBlastedByTenantAt: own?.lastBlastedByTenantAt ?? null }).where(ownRow);
        await undo.update(campaignRecipients).set({ claimedAt: null }).where(eq(campaignRecipients.id, recipientId));
      });
    return { player, release };
  });
}

/** Send to one recipient. Returns 'retry' when Meta asked us to try later. */
async function deliver(db: Db, env: Env, recipientId: string): Promise<'done' | 'retry'> {
  const found = await campaignOf(db, recipientId);
  if (!found || !['QUEUED', 'SENDING'].includes(found.campaign.status)) return 'done';
  const { campaign, playerId } = found;
  const claimed = await claim(db, campaign, playerId, recipientId);
  if (!claimed) {
    await completeIfDone(db, campaign.id);
    return 'done';
  }

  const { player, release } = claimed;
  const vars = campaign.templateVarsJson as TemplateVars;
  let messageId: string;
  try {
    if (player.phoneEncryptedAes256 === null || player.encryptionKeyVersion === null) throw new Error('no phone');
    const phone = await decrypt(parseKeyRing(env.ENCRYPTION_KEYS), {
      keyVersion: player.encryptionKeyVersion,
      value: player.phoneEncryptedAes256,
    });
    ({ messageId } = await createProviders(env).whatsapp.sendTemplate(phone, campaign.templateId, {
      cafeName: vars.cafeName,
      message: vars.message,
      stopToken: await optOutToken(env.PHONE_HMAC_PEPPER, playerId),
    }));
  } catch (error) {
    if (error instanceof SendError && error.retryable) {
      await release();
      return 'retry';
    }
    // Refused for good, or we cannot tell whether it left. Either way it is not sent again.
    await drop(db, campaign, recipientId, 'FAILED', 'SEND_FAILED');
    return 'done';
  }
  await db
    .update(campaignRecipients)
    .set({ status: 'SENT', metaMessageId: messageId, updatedAt: new Date() })
    .where(and(eq(campaignRecipients.id, recipientId), eq(campaignRecipients.status, 'QUEUED')));
  await completeIfDone(db, campaign.id);
  return 'done';
}

/** The queue consumer. A message that keeps failing moves to the dead-letter queue, where it is refunded. */
export async function consumeCampaigns(deps: AppDeps, env: Env, batch: MessageBatch<CampaignMessage>): Promise<void> {
  await deps.openDb(env)(async (db) => {
    const { isLive } = await loadPlatformStatus(db);
    for (const message of batch.messages) {
      const { recipientIds } = message.body;
      if (batch.queue === DEAD_LETTER_QUEUE) {
        for (const id of recipientIds) {
          const found = await campaignOf(db, id);
          if (found) await drop(db, found.campaign, id, 'FAILED', 'GAVE_UP');
        }
        message.ack();
        continue;
      }
      // While the platform is closed nothing is sent or given up: the hourly sweep queues these again.
      let again = false;
      if (isLive) {
        for (const id of recipientIds) if ((await deliver(db, env, id)) === 'retry') again = true;
      }
      // Those already done are passed over on the next try.
      if (again) message.retry({ delaySeconds: 60 * 2 ** (message.attempts - 1) });
      else message.ack();
    }
  });
}

/** Hourly: refund claims that were interrupted, and queue again what never got onto the queue. */
export async function sweepCampaigns(deps: AppDeps, env: Env, now = new Date()): Promise<void> {
  await deps.openDb(env)(async (db) => {
    const waiting = and(eq(campaignRecipients.status, 'QUEUED'), inArray(campaigns.status, ['QUEUED', 'SENDING']));
    const select = () =>
      db
        .select({ id: campaignRecipients.id, campaign: campaigns })
        .from(campaignRecipients)
        .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId));

    const interrupted = await select().where(
      and(
        waiting,
        isNotNull(campaignRecipients.claimedAt),
        lt(campaignRecipients.claimedAt, new Date(now.getTime() - CLAIM_TIMEOUT_MS)),
      ),
    );
    for (const row of interrupted) await drop(db, row.campaign, row.id, 'FAILED', 'INTERRUPTED');

    const stuck = await select().where(
      and(waiting, isNull(campaignRecipients.claimedAt), lt(campaignRecipients.updatedAt, new Date(now.getTime() - STUCK_MS))),
    );
    await enqueue(
      env.CAMPAIGN_QUEUE,
      stuck.map((row) => row.id),
    );
  });
}
