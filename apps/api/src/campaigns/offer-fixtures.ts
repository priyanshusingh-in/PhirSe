// Rows for the database tests of offers: a live platform, cafes with a paid plan, players who agreed, and queued offers.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { Db } from '../db/client';
import { campaignRecipients, campaigns, players, tenantPlayers, tenants } from '../db/schema';
import { encrypt, parseKeyRing } from '../crypto';
import type { CampaignMessage } from './queue';
import type { MessageBatch } from '@cloudflare/workers-types';
import type pg from 'pg';
import { seed } from '../db/seed';

export const ENCRYPTION_KEYS = '{"current":1,"keys":{"1":"sYQvmtnGce6fPQ2nN6wseForZYs9/H+bBWo/HQVbhb8="}}';

/** A live platform with the default settings. */
export async function goLive(client: pg.Client): Promise<void> {
  await seed(client, 'help@test.in');
  await client.query('update platform_config set is_platform_live = true');
}

/** A date `days` after the database's today, so the plan still holds whatever the machine's clock says. */
export async function daysFromDbToday(client: pg.Client, days: number): Promise<string> {
  const { rows } = await client.query<{ day: string }>('select (current_date + $1::int)::text as day', [days]);
  return rows[0]?.day ?? '';
}

export async function makeCafe(db: Db, client: pg.Client, slug: string): Promise<string> {
  const [row] = await db
    .insert(tenants)
    .values({
      slug,
      name: `Cafe ${slug}`,
      ownerEmail: `${slug}@test.in`,
      passwordHash: 'not-used-here',
      planPaidUntil: await daysFromDbToday(client, 365),
      emailVerifiedAt: new Date(),
    })
    .returning({ id: tenants.id });
  if (!row) throw new Error('cafe not created');
  return row.id;
}

/** Players who agreed to this cafe's offers, each with an encrypted email. Returns their ids. */
export async function makePlayers(db: Db, tenantId: string, count: number): Promise<string[]> {
  const ring = parseKeyRing(ENCRYPTION_KEYS);
  const rows = await Promise.all(
    Array.from({ length: count }, async () => {
      const email = await encrypt(ring, `${randomUUID()}@test.in`);
      return {
        googleSubHmac: randomUUID(),
        emailEncryptedAes256: email.value,
        encryptionKeyVersion: email.keyVersion,
      };
    }),
  );
  const inserted = await db.insert(players).values(rows).returning({ id: players.id });
  await db
    .insert(tenantPlayers)
    .values(inserted.map((row) => ({ tenantId, playerId: row.id, consentCafeMarketing: true })));
  return inserted.map((row) => row.id);
}

/** One queued offer to these players. Returns the campaign id and its recipient ids, in the same order. */
export async function makeOffer(
  db: Db,
  tenantId: string,
  playerIds: string[],
  options: { createdAt?: Date; status?: 'QUEUED' | 'COMPLETED' } = {},
): Promise<{ campaignId: string; recipientIds: string[] }> {
  const [campaign] = await db
    .insert(campaigns)
    .values({
      tenantId,
      scope: 'CAFE_ONLY',
      segment: 'ALL',
      templateId: 'phirse_cafe_offer_en',
      templateVarsJson: { language: 'en', cafeName: 'Cafe', message: 'Chai at half price today' },
      recipientCount: playerIds.length,
      status: options.status ?? 'QUEUED',
      idempotencyKey: randomUUID(),
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
    })
    .returning({ id: campaigns.id });
  if (!campaign) throw new Error('campaign not created');
  const rows = await db
    .insert(campaignRecipients)
    .values(playerIds.map((playerId) => ({ campaignId: campaign.id, playerId })))
    .returning({ id: campaignRecipients.id });
  return { campaignId: campaign.id, recipientIds: rows.map((row) => row.id) };
}

/** A queue batch of the given recipient groups, and the message stubs to check afterwards. */
export function batchOf(groups: string[][]) {
  const messages = groups.map((recipientIds) => ({
    body: { recipientIds } satisfies CampaignMessage,
    attempts: 1,
    ack: vi.fn(),
    retry: vi.fn(),
  }));
  const batch = { queue: 'phirse-campaigns', messages } as unknown as MessageBatch<CampaignMessage>;
  return { batch, messages };
}

/** A queue stub that keeps what the sweep sends. */
export function queueStub() {
  const sent: CampaignMessage[] = [];
  return {
    sent,
    queue: {
      sendBatch: (messages: { body: CampaignMessage }[]) => {
        sent.push(...messages.map((message) => message.body));
        return Promise.resolve();
      },
    },
  };
}
