// Offers through the real queue consumer and sweep, on a throwaway Postgres. Run with `pnpm test:db`.
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pgOpenDb, type Db } from '../db/client';
import * as schema from '../db/schema';
import { campaignRecipients, campaigns, players, tenants } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { devOutbox } from '../providers';
import { SendError } from '../providers/types';
import { createTestDatabase } from '../db/test-db';
import { DAILY_SEND_CAP, estimate } from './store';
import { consumeCampaigns, sweepCampaigns } from './send';
import { ENCRYPTION_KEYS, batchOf, goLive, makeCafe, makeOffer, makePlayers, queueStub } from './offer-fixtures';

let client: pg.Client;
let drop: () => Promise<void>;
let deps: AppDeps;
let db: Db;

const queue = queueStub();
const env = {
  DEV_MOCK_MODE: 'true',
  ENCRYPTION_KEYS,
  PLAYER_HMAC_PEPPER: 'player-pepper',
  PLAYER_ORIGIN: 'http://localhost:5173',
  CAMPAIGN_QUEUE: queue.queue,
} as unknown as Env;

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  deps = { openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) };
  db = drizzle(client, { schema });
  await goLive(client);
});
afterAll(() => drop());

// Each test starts with no claims in the last 24 hours and no open offers, so the cap and the waiting count are its own.
beforeEach(async () => {
  devOutbox.clear();
  queue.sent.length = 0;
  vi.restoreAllMocks();
  await client.query('update campaign_recipients set claimed_at = null');
  await client.query("update campaigns set status = 'COMPLETED' where status in ('QUEUED', 'SENDING')");
});

/** Mark recipients as already sent `hoursAgo` hours ago, which uses up the cap for them. */
async function useUpCap(ids: string[], hoursAgo: number): Promise<void> {
  await client.query(
    "update campaign_recipients set status = 'SENT', claimed_at = now() - make_interval(hours => $2::int) where id = any($1::uuid[])",
    [ids, hoursAgo],
  );
}

/** Count of recipients claimed in the last 24 hours, read from the database clock. */
async function claimedLastDay(): Promise<number> {
  const { rows } = await client.query<{ n: string }>(
    "select count(*)::text as n from campaign_recipients where claimed_at > now() - interval '24 hours'",
  );
  return Number(rows[0]?.n);
}

async function statusCounts(ids: string[]): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: campaignRecipients.status })
    .from(campaignRecipients)
    .where(inArray(campaignRecipients.id, ids));
  return rows.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.status]: (acc[row.status] ?? 0) + 1 }), {});
}

describe('daily cap of offers across the platform', () => {
  it('sends at most the cap in 24 hours even when two cafes send at the same time, and keeps the rest queued', async () => {
    const cafeA = await makeCafe(db, client, 'cap-a');
    const cafeB = await makeCafe(db, client, 'cap-b');
    const offerA = await makeOffer(db, cafeA, await makePlayers(db, cafeA, 60));
    const offerB = await makeOffer(db, cafeB, await makePlayers(db, cafeB, 60));
    const groupsOf = (ids: string[]) => Array.from({ length: ids.length / 10 }, (_, i) => ids.slice(i * 10, i * 10 + 10));
    const first = batchOf(groupsOf(offerA.recipientIds));
    const second = batchOf(groupsOf(offerB.recipientIds));

    await Promise.all([consumeCampaigns(deps, env, first.batch), consumeCampaigns(deps, env, second.batch)]);

    const all = [...offerA.recipientIds, ...offerB.recipientIds];
    const counts = await statusCounts(all);
    expect(counts).toEqual({ SENT: DAILY_SEND_CAP, QUEUED: 120 - DAILY_SEND_CAP });
    expect(await claimedLastDay()).toBe(DAILY_SEND_CAP);
    expect(devOutbox.list().filter((entry) => entry.provider === 'email')).toHaveLength(DAILY_SEND_CAP);
  }, 60_000);

  it('leaves capped recipients queued with no pauses, no failure and no dead-letter entry', async () => {
    const cafe = await makeCafe(db, client, 'cap-rest');
    const playerIds = await makePlayers(db, cafe, 3);
    const offer = await makeOffer(db, cafe, playerIds);
    const full = await makeOffer(db, cafe, await makePlayers(db, cafe, DAILY_SEND_CAP), { status: 'COMPLETED' });
    await useUpCap(full.recipientIds, 1);
    const { batch, messages } = batchOf([offer.recipientIds]);

    await consumeCampaigns(deps, env, batch);

    expect(messages[0]?.ack).toHaveBeenCalled();
    expect(messages[0]?.retry).not.toHaveBeenCalled();
    expect(await statusCounts(offer.recipientIds)).toEqual({ QUEUED: 3 });
    const rows = await db.select().from(campaignRecipients).where(inArray(campaignRecipients.id, offer.recipientIds));
    expect(rows.every((row) => row.claimedAt === null && row.errorCode === null)).toBe(true);
    const waiting = await db.select().from(players).where(inArray(players.id, playerIds));
    expect(waiting.every((row) => row.lastBlastedAt === null)).toBe(true);
  });

  it('the sweep queues only the room left under the cap, oldest offer first', async () => {
    const cafe = await makeCafe(db, client, 'sweep');
    const sentOffer = await makeOffer(db, cafe, await makePlayers(db, cafe, DAILY_SEND_CAP - 10), { status: 'COMPLETED' });
    await useUpCap(sentOffer.recipientIds, 1);
    const older = await makeOffer(db, cafe, await makePlayers(db, cafe, 10), {
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    });
    const newer = await makeOffer(db, cafe, await makePlayers(db, cafe, 10));
    await db.update(campaignRecipients).set({ updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }).where(inArray(campaignRecipients.campaignId, [older.campaignId, newer.campaignId]));

    await sweepCampaigns(deps, env);

    const queued = queue.sent.flatMap((message) => message.recipientIds);
    expect(queued).toHaveLength(10);
    expect(queued.every((id) => older.recipientIds.includes(id))).toBe(true);
  });
});

describe('a failed send', () => {
  it('owes nothing back, since no money is held any more', async () => {
    const cafe = await makeCafe(db, client, 'refused');
    const offer = await makeOffer(db, cafe, await makePlayers(db, cafe, 1));
    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError('refused');
    });

    await consumeCampaigns(deps, env, batchOf([offer.recipientIds]).batch);

    const [row] = await db.select().from(campaignRecipients).where(eq(campaignRecipients.id, offer.recipientIds[0] ?? ''));
    expect(row).toMatchObject({ status: 'FAILED', errorCode: 'SEND_REFUSED' });
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, offer.campaignId));
    expect(campaign?.status).toBe('COMPLETED');
    const { rows } = await client.query<{ name: string | null }>("select to_regclass('public.wallet_ledger')::text as name");
    expect(rows[0]?.name).toBeNull();
  });

  it('a rate-limited send is retried and releases its pauses; a quota stop ends the batch without a retry', async () => {
    const cafe = await makeCafe(db, client, 'retry');
    const playerIds = await makePlayers(db, cafe, 2);
    const offer = await makeOffer(db, cafe, playerIds);
    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError('rate_limited');
    });
    const first = batchOf([[offer.recipientIds[0] ?? '']]);

    await consumeCampaigns(deps, env, first.batch);

    expect(first.messages[0]?.retry).toHaveBeenCalled();
    const released = await db.select().from(players).where(eq(players.id, playerIds[0] ?? ''));
    expect(released[0]?.lastBlastedAt).toBeNull();

    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError('quota');
    });
    const second = batchOf([[offer.recipientIds[0] ?? ''], [offer.recipientIds[1] ?? '']]);
    await consumeCampaigns(deps, env, second.batch);

    expect(second.messages.every((message) => message.ack.mock.calls.length === 1)).toBe(true);
    expect(second.messages.some((message) => message.retry.mock.calls.length > 0)).toBe(false);
    expect(await statusCounts(offer.recipientIds)).toEqual({ QUEUED: 2 });
  });
});

describe('the estimate', () => {
  it('shows nothing going out now once the cap is used up, and the whole audience waiting', async () => {
    const cafe = await makeCafe(db, client, 'quote');
    await makeOffer(db, cafe, await makePlayers(db, cafe, 5));
    const used = await makeOffer(db, cafe, await makePlayers(db, cafe, DAILY_SEND_CAP), { status: 'COMPLETED' });
    await useUpCap(used.recipientIds, 2);
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, cafe));
    if (!tenant) throw new Error('cafe missing');
    expect(await claimedLastDay()).toBe(DAILY_SEND_CAP);

    const quote = await estimate(db, tenant, { scope: 'CAFE_ONLY', segment: 'ALL' });

    expect(quote.sendNowCount).toBe(0);
    expect(quote.waitingCount).toBe(quote.recipientCount);
    expect(quote.recipientCount).toBeGreaterThan(0);
  });

  it('quotes the sendNowCount that the hourly sweep then enqueues for the same offer', async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const cafe = await makeCafe(db, client, 'quote-sweep');
    const used = await makeOffer(db, cafe, await makePlayers(db, cafe, DAILY_SEND_CAP - 20), { status: 'COMPLETED' });
    await useUpCap(used.recipientIds, 2);
    // Waiting ahead: an old offer nobody queued (stuck, the sweep re-queues it) and a fresh one already on the queue.
    const stuckAhead = await makeOffer(db, cafe, await makePlayers(db, cafe, 10), {
      createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });
    await db.update(campaignRecipients).set({ updatedAt: twoHoursAgo }).where(eq(campaignRecipients.campaignId, stuckAhead.campaignId));
    await makeOffer(db, cafe, await makePlayers(db, cafe, 5));

    const target = await makeCafe(db, client, 'quote-target');
    const targetPlayers = await makePlayers(db, target, 30);
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, target));
    if (!tenant) throw new Error('cafe missing');
    const quote = await estimate(db, tenant, { scope: 'CAFE_ONLY', segment: 'ALL' });
    expect(quote.sendNowCount).toBe(5);

    // The new offer is queued at creation; make it stuck so that only the sweep can put it on the queue.
    const offer = await makeOffer(db, target, targetPlayers);
    await db.update(campaignRecipients).set({ updatedAt: twoHoursAgo }).where(eq(campaignRecipients.campaignId, offer.campaignId));
    await sweepCampaigns(deps, env);

    const queued = queue.sent.flatMap((message) => message.recipientIds);
    expect(queued.filter((id) => offer.recipientIds.includes(id))).toHaveLength(quote.sendNowCount);
  });
});
