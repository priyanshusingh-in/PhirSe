// WhatsApp webhooks (spec 9.2): delivery results with refunds, "STOP" replies and account alerts.
import { and, eq, inArray } from 'drizzle-orm';
import { readSecret } from '../admin/integrations.ts';
import { refundRecipient } from '../campaigns/store';
import { parseKeyRing, phoneHmac, safeEqual } from '../crypto';
import type { Db } from '../db/client';
import { campaignRecipients, campaigns, metaAlerts, players } from '../db/schema';
import type { Env } from '../env';
import { AppError } from '../errors';
import { stopAllOffers } from '../privacy/opt-out';
import { isMockMode } from '../providers';
import { hmacHex } from '../providers/razorpay';
import { lockTenant } from '../wallet';

const STOP = /^\s*stop(\s+promotions)?\s*[.!]?\s*$/i;

interface Change {
  field?: string;
  value?: {
    statuses?: { id?: string; status?: string; errors?: { code?: number }[] }[];
    messages?: { from?: string; type?: string; text?: { body?: string }; button?: { text?: string } }[];
    event?: string;
  } & Record<string, unknown>;
}

/** Meta signs the raw body with the app secret: `X-Hub-Signature-256: sha256=<hex>`. */
async function checkSignature(db: Db, env: Env, rawBody: string, header: string): Promise<void> {
  const refused = new AppError('SIGNATURE_INVALID', 'Signature check failed');
  if (isMockMode(env)) {
    if (header !== 'mock') throw refused;
    return;
  }
  const secret = await readSecret(db, parseKeyRing(env.ENCRYPTION_KEYS), 'META_APP_SECRET');
  if (secret === null || !safeEqual(`sha256=${await hmacHex(secret, rawBody)}`, header)) throw refused;
}

/** Statuses only move forward: a late "sent" never replaces "delivered" or "failed". */
async function recordStatus(db: Db, messageId: string, status: string, code: string): Promise<void> {
  const [found] = await db
    .select({ id: campaignRecipients.id, campaign: campaigns })
    .from(campaignRecipients)
    .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
    .where(eq(campaignRecipients.metaMessageId, messageId));
  // Login codes report statuses too; they have no recipient row.
  if (!found) return;
  const still = and(eq(campaignRecipients.id, found.id), eq(campaignRecipients.status, 'SENT'));
  if (status === 'delivered' || status === 'read') {
    await db.update(campaignRecipients).set({ status: 'DELIVERED', updatedAt: new Date() }).where(still);
  } else if (status === 'failed') {
    await db.transaction(async (tx) => {
      await lockTenant(tx, found.campaign.tenantId);
      const [changed] = await tx
        .update(campaignRecipients)
        .set({ status: 'FAILED', errorCode: code, updatedAt: new Date() })
        .where(and(eq(campaignRecipients.id, found.id), inArray(campaignRecipients.status, ['SENT'])))
        .returning({ id: campaignRecipients.id });
      if (changed) await refundRecipient(tx, found.campaign, found.id);
    });
  }
}

/** WhatsApp gives the sender as `91XXXXXXXXXX`; sign-in keys a player by the ten digits. */
async function stop(db: Db, env: Env, from: string): Promise<void> {
  const phone = /^91([6-9]\d{9})$/.exec(from)?.[1];
  if (!phone) return;
  const [player] = await db
    .select({ id: players.id })
    .from(players)
    .where(eq(players.phoneHmac, await phoneHmac(env.PHONE_HMAC_PEPPER, phone)));
  if (player) await stopAllOffers(db, player.id, {});
}

export async function handleMetaWebhook(db: Db, env: Env, rawBody: string, signature: string): Promise<void> {
  await checkSignature(db, env, rawBody, signature);
  const event = JSON.parse(rawBody) as { entry?: { changes?: Change[] }[] };
  for (const change of (event.entry ?? []).flatMap((entry) => entry.changes ?? [])) {
    const value = change.value ?? {};
    for (const item of value.statuses ?? []) {
      if (item.id && item.status) await recordStatus(db, item.id, item.status, String(item.errors?.[0]?.code ?? 'UNKNOWN'));
    }
    for (const message of value.messages ?? []) {
      const text = message.text?.body ?? message.button?.text ?? '';
      if (message.from && STOP.test(text)) await stop(db, env, message.from);
    }
    // Every other subscribed field is an account, quality or template notice.
    if (change.field && change.field !== 'messages') {
      await db.insert(metaAlerts).values({
        field: change.field,
        event: typeof value.event === 'string' ? value.event : 'notice',
        detail: JSON.stringify(value).slice(0, 300),
      });
    }
  }
}
