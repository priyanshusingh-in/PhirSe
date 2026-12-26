// Stage 2 of a campaign: claim one recipient, send, record. A claimed row is never sent twice.
import { CAFE_COOLDOWN_DAYS, CAMPAIGN_TEMPLATES, GLOBAL_COOLDOWN_DAYS, NETWORK_COOLDOWN_DAYS, renderCampaign } from '@phirse/shared';
import { and, asc, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { canServe } from '../cafe';
import { decrypt, optOutToken, parseKeyRing } from '../crypto';
import type { Db } from '../db/client';
import { campaignRecipients, campaigns, players, tenantPlayers } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { loadPlatformStatus } from '../platform';
import { createProviders } from '../providers';
import { SendError } from '../providers/types';
import { lockTenant } from '../tenant-lock';
import { enqueue, type CampaignMessage } from './queue';
import {
  DAILY_SEND_CAP,
  claimsSince,
  completeIfDone,
  dayAgo,
  lockDailyCap,
  waitingForSend,
  type CampaignRow,
  type TemplateVars,
} from './store';

/** A sample dead-letter queue name for tests. Deployed names carry an environment suffix (`phirse-campaigns-dlq-production`), so use `isDeadLetterQueue`. */
export const DEAD_LETTER_QUEUE = 'phirse-campaigns-dlq';
export const isDeadLetterQueue = (queue: string): boolean => queue.includes('-dlq');
/** A claim older than this was interrupted: it may or may not have been sent, so it is not resent. */
const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;
const STUCK_MS = 60 * 60 * 1000;

/** What one recipient's turn came to. `stop`: the provider or the daily cap says no more sends now. */
type Outcome = 'done' | 'retry' | 'stop';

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

/** End a waiting recipient without sending. */
async function drop(db: Db, campaign: CampaignRow, recipientId: string, status: 'FAILED' | 'SKIPPED_COOLDOWN', code: string) {
  await db.transaction(async (tx) => {
    await lockTenant(tx, campaign.tenantId);
    await tx
      .update(campaignRecipients)
      .set({ status, errorCode: code, updatedAt: new Date() })
      .where(and(eq(campaignRecipients.id, recipientId), eq(campaignRecipients.status, 'QUEUED')));
  });
  await completeIfDone(db, campaign.id);
}

/**
 * Take one recipient for sending. Consent, opt-out, erasure, plan, pauses and the daily cap are all checked again
 * here, and the pauses start before the email is sent, so that two campaigns cannot reach the same person.
 * Locks: the cafe's row, then the player and the recipient, then the platform-wide cap last.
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
    else if (player.deleteRequestedAt !== null) skip = 'DELETION_PENDING';
    else if (player.emailEncryptedAes256 === null) skip = 'NO_EMAIL';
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
      return null;
    }

    // Last lock. Nothing is written before it, so a capped recipient stays QUEUED with no pauses started.
    await lockDailyCap(tx);
    if ((await claimsSince(tx, dayAgo(now))) >= DAILY_SEND_CAP) return 'capped' as const;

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

    /** The send did not go: undo the claim and the pauses it started, or the next try would skip itself. */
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

/** Send to one recipient. */
async function deliver(db: Db, env: Env, recipientId: string): Promise<Outcome> {
  const found = await campaignOf(db, recipientId);
  if (!found || !['QUEUED', 'SENDING'].includes(found.campaign.status)) return 'done';
  const { campaign, playerId } = found;
  const claimed = await claim(db, campaign, playerId, recipientId);
  if (claimed === 'capped') {
    console.warn('campaign send stopped', 'daily cap');
    return 'stop';
  }
  if (claimed === null) {
    await completeIfDone(db, campaign.id);
    return 'done';
  }

  const { player, release } = claimed;
  const vars = campaign.templateVarsJson as TemplateVars;
  try {
    if (player.emailEncryptedAes256 === null || player.encryptionKeyVersion === null) throw new SendError('refused', 'no email');
    const to = await decrypt(parseKeyRing(env.ENCRYPTION_KEYS), {
      keyVersion: player.encryptionKeyVersion,
      value: player.emailEncryptedAes256,
    });
    const token = await optOutToken(env.PLAYER_HMAC_PEPPER, playerId);
    const language = campaign.templateId === CAMPAIGN_TEMPLATES.hi.id ? 'hi' : 'en';
    const mail = renderCampaign(language, vars.cafeName, vars.message, `${env.PLAYER_ORIGIN}/privacy#token=${token}`);
    const providerMessageId = await createProviders(env).email.send(to, mail.subject, mail.text, {
      headers: {
        'List-Unsubscribe': `<${env.PLAYER_ORIGIN}/v1/privacy/unsubscribe/${token}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      idempotencyKey: recipientId,
    });
    await db
      .update(campaignRecipients)
      .set({ status: 'SENT', providerMessageId, updatedAt: new Date() })
      .where(and(eq(campaignRecipients.id, recipientId), eq(campaignRecipients.status, 'QUEUED')));
    await completeIfDone(db, campaign.id);
    return 'done';
  } catch (error) {
    const kind = error instanceof SendError ? error.kind : 'unknown';
    if (kind === 'rate_limited') {
      await release();
      return 'retry';
    }
    if (kind === 'quota' || kind === 'not_accepted') {
      console.warn('campaign send stopped', kind);
      await release();
      return 'stop';
    }
    // Refused for good, or we cannot tell whether it left. Either way it is never sent again.
    await drop(db, campaign, recipientId, 'FAILED', kind === 'refused' ? 'SEND_REFUSED' : 'SEND_UNKNOWN');
    return 'done';
  }
}

/**
 * The queue consumer. A rate-limited send is retried; a stop (quota, a refused key or domain, the daily cap) is
 * acknowledged and left to the hourly sweep. A message that keeps failing moves to the dead-letter queue, where its
 * waiting recipients are given up.
 */
export async function consumeCampaigns(deps: AppDeps, env: Env, batch: MessageBatch<CampaignMessage>): Promise<void> {
  await deps.openDb(env)(async (db) => {
    const { isLive } = await loadPlatformStatus(db);
    let stopped = false;
    for (const message of batch.messages) {
      const { recipientIds } = message.body;
      if (isDeadLetterQueue(batch.queue)) {
        for (const id of recipientIds) {
          const found = await campaignOf(db, id);
          if (found) await drop(db, found.campaign, id, 'FAILED', 'GAVE_UP');
        }
        message.ack();
        continue;
      }
      // While the platform is closed nothing is sent or given up: the hourly sweep queues these again.
      let again = false;
      if (isLive && !stopped) {
        for (const id of recipientIds) {
          const outcome = await deliver(db, env, id);
          if (outcome === 'stop') {
            stopped = true;
            break;
          }
          if (outcome === 'retry') again = true;
        }
      }
      // Those already done are passed over on the next try. A stop is never retried: retries would end in the dead-letter queue.
      if (again && !stopped) message.retry({ delaySeconds: 60 * 2 ** (message.attempts - 1) });
      else message.ack();
    }
  });
}

/** Hourly: refund nothing, but end interrupted claims, and queue again what never got onto the queue, within the daily cap. */
export async function sweepCampaigns(deps: AppDeps, env: Env, now = new Date()): Promise<{ interrupted: number; requeued: number }> {
  return deps.openDb(env)(async (db) => {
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
    const counts = { interrupted: interrupted.length, requeued: 0 };

    // Fresh waiting recipients are already on the queue and take the cap before these, so they use up the room too.
    const stale = new Date(now.getTime() - STUCK_MS);
    const fresh = (await waitingForSend(db)) - (await waitingForSend(db, stale));
    const room = DAILY_SEND_CAP - (await claimsSince(db, dayAgo(now))) - fresh;
    if (room <= 0) return counts;
    const stuck = await select()
      .where(and(waiting, isNull(campaignRecipients.claimedAt), lt(campaignRecipients.updatedAt, stale)))
      .orderBy(asc(campaigns.createdAt), asc(campaignRecipients.id))
      .limit(room);
    await enqueue(
      env.CAMPAIGN_QUEUE,
      stuck.map((row) => row.id),
    );
    counts.requeued = stuck.length;
    return counts;
  });
}
