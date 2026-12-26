// Complaints, permanent bounces and stop links on a throwaway Postgres. Run with `pnpm test:db`.
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { optOutToken } from '../crypto';
import { pgOpenDb, type Db } from '../db/client';
import * as schema from '../db/schema';
import { campaignRecipients, players } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { createTestDatabase } from '../db/test-db';
import { goLive, makeCafe, makeOffer, makePlayers } from '../campaigns/offer-fixtures';

const SECRET = `whsec_${btoa(String.fromCharCode(...new Uint8Array(24).map((_, i) => i + 1)))}`;
const PEPPER = 'player-pepper';
const ORIGIN = 'http://localhost:5173';

let client: pg.Client;
let drop: () => Promise<void>;
let db: Db;
let app: ReturnType<typeof createApp>;
const env = { RESEND_WEBHOOK_SECRET: SECRET, PLAYER_HMAC_PEPPER: PEPPER, PLAYER_ORIGIN: ORIGIN } as unknown as Env;

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  const deps: AppDeps = { openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) };
  app = createApp(deps);
  db = drizzle(client, { schema });
  await goLive(client);
});
afterAll(() => drop());

async function sign(raw: string, id: string, timestamp: string): Promise<string> {
  const keyBytes = Uint8Array.from(atob(SECRET.slice('whsec_'.length)), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${raw}`));
  return `v1,${btoa(String.fromCharCode(...new Uint8Array(mac)))}`;
}

/** An offer to one new player, already sent under this provider id. Returns the player id. */
async function sentTo(tenantId: string, sendId: string): Promise<string> {
  const [playerId] = await makePlayers(db, tenantId, 1);
  const offer = await makeOffer(db, tenantId, [playerId ?? '']);
  await db
    .update(campaignRecipients)
    .set({ status: 'SENT', providerMessageId: sendId })
    .where(inArray(campaignRecipients.id, offer.recipientIds));
  return playerId ?? '';
}

async function optedOut(playerId: string): Promise<boolean> {
  const [row] = await db.select({ globalOptOut: players.globalOptOut }).from(players).where(eq(players.id, playerId));
  return row?.globalOptOut === true;
}

async function optOutLogs(playerId: string): Promise<number> {
  const { rows } = await client.query<{ n: string }>(
    "select count(*)::text as n from consent_audit_logs where player_id = $1 and action = 'OPT_OUT'",
    [playerId],
  );
  return Number(rows[0]?.n);
}

/** Posts a signed event and returns the response status. */
async function deliver(event: { type: string; data: Record<string, unknown> }): Promise<number> {
  const raw = JSON.stringify({ created_at: '2026-01-01T00:00:00Z', ...event });
  const id = crypto.randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await app.request(
    '/v1/webhooks/resend',
    {
      method: 'POST',
      headers: {
        'svix-id': id,
        'svix-timestamp': timestamp,
        'svix-signature': await sign(raw, id, timestamp),
        'content-type': 'application/json',
      },
      body: raw,
    },
    env,
  );
  return response.status;
}

describe('Resend complaints and bounces', () => {
  it('a complaint stops that customer once; a repeat changes nothing', async () => {
    const cafe = await makeCafe(db, client, 'complaint');
    const player = await sentTo(cafe, 'send-complaint');

    expect(await deliver({ type: 'email.complained', data: { email_id: 'send-complaint' } })).toBe(200);
    expect(await deliver({ type: 'email.complained', data: { email_id: 'send-complaint' } })).toBe(200);

    expect(await optedOut(player)).toBe(true);
    expect(await optOutLogs(player)).toBe(1);
  });

  it('a permanent bounce stops that customer; a temporary one does not', async () => {
    const cafe = await makeCafe(db, client, 'bounce');
    const permanent = await sentTo(cafe, 'send-permanent');
    const temporary = await sentTo(cafe, 'send-temporary');

    await deliver({ type: 'email.bounced', data: { email_id: 'send-permanent', bounce: { type: 'Permanent' } } });
    await deliver({ type: 'email.bounced', data: { email_id: 'send-temporary', bounce: { type: 'Transient' } } });

    expect(await optedOut(permanent)).toBe(true);
    expect(await optedOut(temporary)).toBe(false);
  });

  it('an unknown message id is acknowledged and changes nothing', async () => {
    const cafe = await makeCafe(db, client, 'unknown');
    const player = await sentTo(cafe, 'send-known');

    expect(await deliver({ type: 'email.complained', data: { email_id: 'send-unknown' } })).toBe(200);
    expect(await optedOut(player)).toBe(false);
  });

  it('other events change nothing', async () => {
    const cafe = await makeCafe(db, client, 'other');
    const player = await sentTo(cafe, 'send-other');

    expect(await deliver({ type: 'email.delivered', data: { email_id: 'send-other' } })).toBe(200);
    expect(await optedOut(player)).toBe(false);
  });
});

describe('stop links', () => {
  it('a POST from a mail client stops the player once; a GET of the same link stops nothing', async () => {
    const cafe = await makeCafe(db, client, 'stop-link');
    const [posted, opened] = await makePlayers(db, cafe, 2);
    const postedToken = await optOutToken(PEPPER, posted ?? '');
    const openedToken = await optOutToken(PEPPER, opened ?? '');

    const get = await app.request(`/v1/privacy/unsubscribe/${openedToken}`, {}, env);
    expect(get.status).toBe(302);
    expect(await optedOut(opened ?? '')).toBe(false);

    const first = await app.request(`/v1/privacy/unsubscribe/${postedToken}`, { method: 'POST' }, env);
    const again = await app.request(`/v1/privacy/unsubscribe/${postedToken}`, { method: 'POST' }, env);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(await optedOut(posted ?? '')).toBe(true);
    expect(await optOutLogs(posted ?? '')).toBe(1);
  });
});
