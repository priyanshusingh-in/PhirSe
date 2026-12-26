// Needs Postgres: run with `pnpm test:db`.
import {
  adminOverviewSchema,
  adminPlatformConfigSchema,
  couponListResponseSchema,
  couponSchema,
  errorBodySchema,
  platformStatusSchema,
  pricingListResponseSchema,
  pricingVersionSchema,
} from '@phirse/shared';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { pgOpenDb, type OpenDb } from '../db/client';
import { seed } from '../db/seed';
import * as schema from '../db/schema';
import { createTestDatabase } from '../db/test-db';
import { drizzle } from 'drizzle-orm/node-postgres';
import { COOKIE_NAME } from './auth.ts';
import { createAdmin } from './create-admin.ts';
import { createSession, SESSION_ABSOLUTE_SECONDS } from './sessions.ts';

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('expected a row');
  return row;
}

let url: string;
let client: pg.Client;
let drop: () => Promise<void>;
let openDb: OpenDb;
let adminId: string;
let sessionToken: string;

const pepper = 'test-pepper-do-not-use-in-production';
const PASSWORD = 'Correct-horse-battery-1';

const app = () => createApp({ openDb: () => openDb, hit: () => Promise.resolve({ allowed: true }) });
/** One fresh connection per request, so two concurrent requests really run on two connections. */
const concurrentApp = () => createApp({ openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) });

const cookie = (): Record<string, string> => ({ cookie: `${COOKIE_NAME}=${sessionToken}` });

const PRICING = { planPaise: 99900 };

async function postJson(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app().request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function patchJson(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app().request(path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function auditRows(action: string): Promise<{ action: string; target_id: string | null; payload_json: unknown }[]> {
  const res = await client.query(`select action, target_id, payload_json from admin_audit_logs where action = $1 order by created_at`, [action]);
  return res.rows as { action: string; target_id: string | null; payload_json: unknown }[];
}

async function configRow(): Promise<{ is_platform_live: boolean; updated_at: Date; player_coming_soon_headline: string }> {
  const res = await client.query('select is_platform_live, updated_at, player_coming_soon_headline from platform_config');
  return one(res.rows) as { is_platform_live: boolean; updated_at: Date; player_coming_soon_headline: string };
}

async function currentPlanPaise(): Promise<number> {
  const res = await client.query<{ plan_paise: number }>('select plan_paise from platform_pricing order by created_at desc, id desc limit 1');
  return one(res.rows).plan_paise;
}

async function pricingCount(): Promise<number> {
  const res = await client.query<{ n: string }>('select count(*) as n from platform_pricing');
  return Number(one(res.rows).n);
}

beforeAll(async () => {
  ({ url, client, drop } = await createTestDatabase());
  const db = drizzle(client, { schema });
  openDb = async (fn) => fn(db);
  await seed(client, 'help@test.in');
  const admin = await createAdmin(db, pepper, { email: 'platform-admin@test.in', password: PASSWORD });
  adminId = admin.id;
  sessionToken = await createSession(db, adminId, new Date());
});

afterAll(() => drop());

describe('auth on the platform routes', () => {
  const routes: [string, string][] = [
    ['GET', '/v1/admin/platform/config'],
    ['PATCH', '/v1/admin/platform/config'],
    ['GET', '/v1/admin/pricing'],
    ['POST', '/v1/admin/pricing'],
    ['GET', '/v1/admin/overview'],
    ['GET', '/v1/admin/coupons'],
    ['POST', '/v1/admin/coupons'],
    ['PATCH', '/v1/admin/coupons/00000000-0000-4000-8000-000000000000'],
  ];

  it('returns 401 UNAUTHENTICATED with no cookie, a garbage cookie or an expired session, and changes nothing', async () => {
    const db = drizzle(client, { schema });
    const expiredToken = await createSession(db, adminId, new Date(Date.now() - (SESSION_ABSOLUTE_SECONDS + 60) * 1000));

    for (const [method, path] of routes) {
      const before = await configRow();
      const pricingBefore = await pricingCount();
      const auditBefore = (await client.query<{ n: string }>('select count(*) as n from admin_audit_logs')).rows[0]?.n ?? '0';

      for (const headers of [
        {},
        { cookie: `${COOKIE_NAME}=garbage` },
        { cookie: `${COOKIE_NAME}=${expiredToken}` },
      ]) {
        const init: RequestInit = {
          method,
          headers: { 'content-type': 'application/json', ...headers },
        };
        if (method === 'PATCH' || method === 'POST') {
          init.body = JSON.stringify({ isPlatformLive: true, ...PRICING });
        }
        const res = await app().request(path, init);
        expect(res.status, `${method} ${path}`).toBe(401);
        expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
      }

      const after = await configRow();
      expect(after.is_platform_live).toBe(before.is_platform_live);
      expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
      expect(await pricingCount()).toBe(pricingBefore);
      const auditAfter = (await client.query<{ n: string }>('select count(*) as n from admin_audit_logs')).rows[0]?.n ?? '0';
      expect(auditAfter).toBe(auditBefore);
    }
  });
});

describe('GET /v1/admin/platform/config', () => {
  it('returns the seeded config', async () => {
    const res = await app().request('/v1/admin/platform/config', { headers: cookie() });
    expect(res.status).toBe(200);
    const body = adminPlatformConfigSchema.parse(await res.json());
    expect(body.isPlatformLive).toBe(false);
    expect(body.supportEmail).toBe('help@test.in');
    expect(body).toMatchObject({ grievanceName: 'ByteFwd Support', grievanceEmail: 'help@test.in' });
    expect(body.updatedByAdminId).toBeNull();
    expect(body.playerComingSoonHeadline).toBe('Launching shortly');
    expect(body.partnerComingSoonHeadline).toBe('Partner portal launching soon');
  });

  it('is 404 NOT_FOUND when the config row is missing', async () => {
    await client.query('delete from platform_config');
    try {
      const res = await app().request('/v1/admin/platform/config', { headers: cookie() });
      expect(res.status).toBe(404);
      expect(errorBodySchema.parse(await res.json()).code).toBe('NOT_FOUND');
    } finally {
      await seed(client, 'help@test.in');
    }
    const res = await app().request('/v1/admin/platform/config', { headers: cookie() });
    expect(res.status).toBe(200);
  });
});

describe('PATCH /v1/admin/platform/config', () => {
  it('sets all text fields trimmed in one request, audits the changes and feeds /v1/platform/status', async () => {
    await new Promise((r) => setTimeout(r, 10));
    const before = await configRow();

    const res = await patchJson('/v1/admin/platform/config', {
      playerComingSoonHeadline: '  Opening soon  ',
      playerComingSoonSubtext: '  Come back and play.  ',
      partnerComingSoonHeadline: '  Partners first  ',
      partnerComingSoonSubtext: '  Cafes get ready.  ',
      supportEmail: '  help@phirse.in  ',
    }, cookie());
    expect(res.status).toBe(200);
    const body = adminPlatformConfigSchema.parse(await res.json());
    expect(body.playerComingSoonHeadline).toBe('Opening soon');
    expect(body.playerComingSoonSubtext).toBe('Come back and play.');
    expect(body.partnerComingSoonHeadline).toBe('Partners first');
    expect(body.partnerComingSoonSubtext).toBe('Cafes get ready.');
    expect(body.supportEmail).toBe('help@phirse.in');
    expect(body.updatedByAdminId).toBe(adminId);
    // Not an ordering check: the old value is the database's clock, the new one the app's, and the two can differ.
    expect(Date.parse(body.updatedAt)).not.toBe(before.updated_at.getTime());

    const status = platformStatusSchema.parse(await (await app().request('/v1/platform/status')).json());
    expect(status.isLive).toBe(false);
    if (!status.isLive) {
      expect(status.comingSoon.player).toEqual({ headline: 'Opening soon', subtext: 'Come back and play.' });
      expect(status.comingSoon.partner).toEqual({ headline: 'Partners first', subtext: 'Cafes get ready.' });
      expect(status.comingSoon.supportEmail).toBe('help@phirse.in');
    }

    const rows = await auditRows('PLATFORM_CONFIG_UPDATED');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.target_id).toBe('platform_config');
    const payload = rows[0]?.payload_json as { changes: Record<string, { from: string; to: string }> };
    expect(Object.keys(payload.changes).sort()).toEqual([
      'partnerComingSoonHeadline',
      'partnerComingSoonSubtext',
      'playerComingSoonHeadline',
      'playerComingSoonSubtext',
      'supportEmail',
    ]);
    expect(payload.changes.playerComingSoonHeadline).toEqual({ from: 'Launching shortly', to: 'Opening soon' });
    expect(payload.changes.supportEmail).toEqual({ from: 'help@test.in', to: 'help@phirse.in' });
  });

  it('changes only the one field it is given', async () => {
    const res = await patchJson('/v1/admin/platform/config', { playerComingSoonHeadline: 'Just the headline' }, cookie());
    expect(res.status).toBe(200);
    const body = adminPlatformConfigSchema.parse(await res.json());
    expect(body.playerComingSoonHeadline).toBe('Just the headline');
    expect(body.playerComingSoonSubtext).toBe('Come back and play.');
    expect(body.partnerComingSoonHeadline).toBe('Partners first');
    expect(body.supportEmail).toBe('help@phirse.in');
  });

  it('stores the grievance contact trimmed, lets the email be cleared again and audits it', async () => {
    const set = await patchJson(
      '/v1/admin/platform/config',
      { grievanceName: '  Test Officer  ', grievanceEmail: '  privacy@phirse.in  ' },
      cookie(),
    );
    expect(set.status).toBe(200);
    expect(adminPlatformConfigSchema.parse(await set.json())).toMatchObject({
      grievanceName: 'Test Officer',
      grievanceEmail: 'privacy@phirse.in',
    });

    const cleared = await patchJson('/v1/admin/platform/config', { grievanceEmail: '' }, cookie());
    expect(cleared.status).toBe(200);
    expect(adminPlatformConfigSchema.parse(await cleared.json())).toMatchObject({
      grievanceName: 'Test Officer',
      grievanceEmail: '',
    });

    const rows = await auditRows('PLATFORM_CONFIG_UPDATED');
    const payload = rows.at(-1)?.payload_json as { changes: Record<string, { from: string; to: string }> };
    expect(payload.changes).toEqual({ grievanceEmail: { from: 'privacy@phirse.in', to: '' } });

    const bad = await patchJson('/v1/admin/platform/config', { grievanceEmail: 'not-an-email' }, cookie());
    expect(bad.status).toBe(400);
  });

  it('writes nothing when the patch changes nothing', async () => {
    const before = await configRow();
    const auditBefore = (await auditRows('PLATFORM_CONFIG_UPDATED')).length;

    const res = await patchJson('/v1/admin/platform/config', { playerComingSoonHeadline: 'Just the headline' }, cookie());
    expect(res.status).toBe(200);
    const body = adminPlatformConfigSchema.parse(await res.json());
    expect(body.updatedAt).toBe(before.updated_at.toISOString());
    expect((await configRow()).updated_at.getTime()).toBe(before.updated_at.getTime());
    expect((await auditRows('PLATFORM_CONFIG_UPDATED')).length).toBe(auditBefore);
  });

  it('rejects invalid bodies with 400 VALIDATION_ERROR and changes nothing', async () => {
    const before = await configRow();
    const auditBefore = await client.query<{ n: string }>('select count(*) as n from admin_audit_logs');

    const badBodies: unknown[] = [
      {},
      { unknownKey: 1 },
      { playerComingSoonHeadline: 'x'.repeat(81) },
      { playerComingSoonSubtext: 'x'.repeat(241) },
      { supportEmail: 'not-an-email' },
      { isPlatformLive: 'yes' },
      'this is not json',
    ];
    for (const body of badBodies) {
      const res = await patchJson('/v1/admin/platform/config', body, cookie());
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    }

    const after = await configRow();
    expect(after.player_coming_soon_headline).toBe(before.player_coming_soon_headline);
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
    const auditAfter = await client.query<{ n: string }>('select count(*) as n from admin_audit_logs');
    expect(auditAfter.rows[0]?.n).toBe(auditBefore.rows[0]?.n);
  });

  it('stores an HTML-looking headline as plain text and returns it exactly', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    const res = await patchJson('/v1/admin/platform/config', { partnerComingSoonHeadline: evil }, cookie());
    expect(res.status).toBe(200);
    const body = adminPlatformConfigSchema.parse(await res.json());
    expect(body.partnerComingSoonHeadline).toBe(evil);

    const status = platformStatusSchema.parse(await (await app().request('/v1/platform/status')).json());
    if (!status.isLive) expect(status.comingSoon.partner.headline).toBe(evil);

    const stored = await client.query<{ partner_coming_soon_headline: string }>('select partner_coming_soon_headline from platform_config');
    expect(one(stored.rows).partner_coming_soon_headline).toBe(evil);
  });
});

describe('activation guard', () => {
  it('refuses to go live without pricing and writes nothing', async () => {
    expect(await pricingCount()).toBe(0);
    const auditBefore = (await client.query<{ n: string }>('select count(*) as n from admin_audit_logs')).rows[0]?.n ?? '0';

    const res = await patchJson('/v1/admin/platform/config', { isPlatformLive: true }, cookie());
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('PRICING_NOT_CONFIGURED');
    expect((await configRow()).is_platform_live).toBe(false);
    expect((await app().request('/v1/platform/status')).status).toBe(200);
    expect(platformStatusSchema.parse(await (await app().request('/v1/platform/status')).json()).isLive).toBe(false);
    const auditAfter = (await client.query<{ n: string }>('select count(*) as n from admin_audit_logs')).rows[0]?.n ?? '0';
    expect(auditAfter).toBe(auditBefore);
  });

  it('refuses a combined live-plus-text patch as a whole', async () => {
    const before = await configRow();
    const updatesBefore = (await auditRows('PLATFORM_CONFIG_UPDATED')).length;
    const res = await patchJson(
      '/v1/admin/platform/config',
      { isPlatformLive: true, playerComingSoonHeadline: 'Should not stick' },
      cookie(),
    );
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('PRICING_NOT_CONFIGURED');
    const after = await configRow();
    expect(after.is_platform_live).toBe(false);
    expect(after.player_coming_soon_headline).toBe(before.player_coming_soon_headline);
    expect(await auditRows('PLATFORM_LIVE_ENABLED')).toHaveLength(0);
    const updates = (await auditRows('PLATFORM_CONFIG_UPDATED')).slice(updatesBefore);
    expect(updates).toHaveLength(0);
    for (const row of updates) {
      const payload = row.payload_json as { changes: Record<string, unknown> };
      expect(payload.changes.playerComingSoonHeadline).toBeUndefined();
    }
  });
});

describe('pricing', () => {
  it('creates a version with 201 and audits it', async () => {
    const res = await postJson('/v1/admin/pricing', PRICING, cookie());
    expect(res.status).toBe(201);
    const body = pricingVersionSchema.parse(await res.json());
    expect(body.configuredByAdminId).toBe(adminId);
    expect(body).toMatchObject(PRICING);

    const rows = await auditRows('PLATFORM_PRICING_SET');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.target_id).toBe(body.id);
    expect(rows[0]?.payload_json).toEqual(PRICING);
  });

  it('inserts a second version and never touches the first', async () => {
    const first = await client.query('select * from platform_pricing');
    const secondPricing = { planPaise: 89900 };
    const res = await postJson('/v1/admin/pricing', secondPricing, cookie());
    expect(res.status).toBe(201);
    const body = pricingVersionSchema.parse(await res.json());
    expect(body.planPaise).toBe(89900);

    const after = await client.query('select * from platform_pricing order by created_at, id');
    expect(after.rows).toHaveLength(2);
    expect(after.rows[0]).toEqual(first.rows[0]);
    expect(await auditRows('PLATFORM_PRICING_SET')).toHaveLength(2);

    const list = pricingListResponseSchema.parse(await (await app().request('/v1/admin/pricing', { headers: cookie() })).json());
    expect(list.versions).toHaveLength(2);
    expect(list.versions[0]?.id).toBe(body.id);
    expect(list.versions[1]?.planPaise).toBe(PRICING.planPaise);
  });

  it('accepts a free plan (0) and records it', async () => {
    const res = await postJson('/v1/admin/pricing', { planPaise: 0 }, cookie());
    expect(res.status).toBe(201);
    expect(pricingVersionSchema.parse(await res.json()).planPaise).toBe(0);
    expect(await currentPlanPaise()).toBe(0);
    // Put the paid price back so later tests see the usual plan.
    expect((await postJson('/v1/admin/pricing', PRICING, cookie())).status).toBe(201);
  });

  it('rejects invalid bodies with 400 and inserts nothing', async () => {
    const before = await pricingCount();
    const badBodies: unknown[] = [
      { planPaise: -1 },
      { planPaise: 1.5 },
      { planPaise: 2_000_000_001 },
      { planPaise: '99900' },
      {}, // missing the price
      { planPaise: 99900, basePlanPaise: 99900 }, // the old fields are refused
      { ...PRICING, extra: 1 },
      'not json',
    ];

    for (const body of badBodies) {
      const res = await postJson('/v1/admin/pricing', body, cookie());
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    }
    expect(await pricingCount()).toBe(before);
  });
});

describe('coupons', () => {
  const COUPON = { code: 'chai10', percentOff: 10, startsOn: null, expiresOn: '2099-12-31', maxUses: 5 };

  it('creates a coupon in upper case, audits it and lists it with no uses', async () => {
    const res = await postJson('/v1/admin/coupons', COUPON, cookie());
    expect(res.status).toBe(201);
    const body = couponSchema.parse(await res.json());
    expect(body).toMatchObject({ code: 'CHAI10', percentOff: 10, maxUses: 5, usedCount: 0, isActive: true });

    const rows = await auditRows('COUPON_CREATED');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.target_id).toBe(body.id);

    const list = couponListResponseSchema.parse(await (await app().request('/v1/admin/coupons', { headers: cookie() })).json());
    expect(list.coupons.map((c) => c.code)).toEqual(['CHAI10']);
  });

  it('refuses a code in use already, whatever its case, with 409 and no second row', async () => {
    const res = await postJson('/v1/admin/coupons', { ...COUPON, code: 'Chai10' }, cookie());
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('CONFLICT');
    const count = await client.query<{ n: string }>('select count(*) as n from coupons');
    expect(one(count.rows).n).toBe('1');
    expect(await auditRows('COUPON_CREATED')).toHaveLength(1);
  });

  it('refuses invalid bodies with 400 and inserts nothing', async () => {
    const badBodies: unknown[] = [
      { ...COUPON, percentOff: 0 },
      { ...COUPON, percentOff: 101 },
      { ...COUPON, code: 'ab' },
      { ...COUPON, code: 'bad code' },
      { ...COUPON, expiresOn: '2099-1-1' },
      { ...COUPON, startsOn: '2100-01-01' },
      { ...COUPON, maxUses: 0 },
      { ...COUPON, isActive: false },
      'not json',
    ];
    for (const body of badBodies) {
      const res = await postJson('/v1/admin/coupons', body, cookie());
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const count = await client.query<{ n: string }>('select count(*) as n from coupons');
    expect(one(count.rows).n).toBe('1');
  });

  it('switches a coupon off once and audits it; switching off again changes nothing', async () => {
    const id = one((await client.query<{ id: string }>('select id from coupons')).rows).id;
    const off = await patchJson(`/v1/admin/coupons/${id}`, { isActive: false }, cookie());
    expect(off.status).toBe(200);
    expect(couponSchema.parse(await off.json()).isActive).toBe(false);
    expect(await auditRows('COUPON_SWITCHED_OFF')).toHaveLength(1);

    const again = await patchJson(`/v1/admin/coupons/${id}`, { isActive: false }, cookie());
    expect(again.status).toBe(200);
    expect(await auditRows('COUPON_SWITCHED_OFF')).toHaveLength(1);
  });

  it('refuses to switch a coupon back on, and answers 404 for unknown coupons', async () => {
    const id = one((await client.query<{ id: string }>('select id from coupons')).rows).id;
    expect((await patchJson(`/v1/admin/coupons/${id}`, { isActive: true }, cookie())).status).toBe(400);
    expect((await patchJson('/v1/admin/coupons/00000000-0000-4000-8000-000000000000', { isActive: false }, cookie())).status).toBe(404);
    expect((await patchJson('/v1/admin/coupons/not-an-id', { isActive: false }, cookie())).status).toBe(404);
  });
});

describe('going live', () => {
  it('opens the gate only after pricing exists, and audits both directions', async () => {
    const playApp = app();
    playApp.get('/v1/play/ping', (c) => c.json({ pong: true }));

    const before = await playApp.request('/v1/play/ping');
    expect(before.status).toBe(503);
    expect(errorBodySchema.parse(await before.json()).code).toBe('PLATFORM_NOT_LIVE');

    const res = await patchJson('/v1/admin/platform/config', { isPlatformLive: true }, cookie());
    expect(res.status).toBe(200);
    expect(adminPlatformConfigSchema.parse(await res.json()).isPlatformLive).toBe(true);

    expect(await (await playApp.request('/v1/platform/status')).json()).toEqual({ isLive: true });
    expect((await playApp.request('/v1/play/ping')).status).toBe(200);
    expect((await auditRows('PLATFORM_LIVE_ENABLED'))).toHaveLength(1);

    // Admin routes keep working while live.
    expect((await playApp.request('/v1/admin/overview', { headers: cookie() })).status).toBe(200);

    const off = await patchJson('/v1/admin/platform/config', { isPlatformLive: false }, cookie());
    expect(off.status).toBe(200);
    const status = platformStatusSchema.parse(await (await playApp.request('/v1/platform/status')).json());
    expect(status.isLive).toBe(false);
    expect((await playApp.request('/v1/play/ping')).status).toBe(503);
    expect((await auditRows('PLATFORM_LIVE_DISABLED'))).toHaveLength(1);
  });
});

describe('concurrency', () => {
  it('two simultaneous go-live patches both return 200 with exactly one audit row', async () => {
    const [a, b] = await Promise.all([
      concurrentApp().request('/v1/admin/platform/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${sessionToken}` },
        body: JSON.stringify({ isPlatformLive: true }),
      }),
      concurrentApp().request('/v1/admin/platform/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${sessionToken}` },
        body: JSON.stringify({ isPlatformLive: true }),
      }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((await configRow()).is_platform_live).toBe(true);
    expect(await auditRows('PLATFORM_LIVE_ENABLED')).toHaveLength(2); // one from "going live", one here

    await patchJson('/v1/admin/platform/config', { isPlatformLive: false }, cookie());
  });

  it('two simultaneous pricing posts both return 201 and both rows exist', async () => {
    const before = await pricingCount();
    const post = () =>
      concurrentApp().request('/v1/admin/pricing', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${sessionToken}` },
        body: JSON.stringify(PRICING),
      });
    const [a, b] = await Promise.all([post(), post()]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(await pricingCount()).toBe(before + 2);
    const list = pricingListResponseSchema.parse(await (await app().request('/v1/admin/pricing', { headers: cookie() })).json());
    expect(list.versions.length).toBe(before + 2);
  });
});

describe('GET /v1/admin/overview', () => {
  it('reports an empty seeded platform', async () => {
    const res = await app().request('/v1/admin/overview', { headers: cookie() });
    expect(res.status).toBe(200);
    const body = adminOverviewSchema.parse(await res.json());
    expect(body.isPlatformLive).toBe(false);
    expect(body.readiness).toEqual({ pricingConfigured: true, secretsConfigured: [] });
    expect(body.kpis).toEqual({
      activeTenants: 0,
      suspendedTenants: 0,
      players: 0,
      gameSessionsCompleted: 0,
      vouchersIssued: 0,
      vouchersRedeemed: 0,
    });
  });

  it('counts the inserted rows and never exposes a secret value', async () => {
    await client.query(
      `insert into tenants (id, slug, name, owner_email, password_hash, status) values
        ('11111111-1111-1111-1111-111111111111', 'cafe-one', 'Cafe One', 'one@test.in', 'x', 'ACTIVE'),
        ('22222222-2222-2222-2222-222222222222', 'cafe-two', 'Cafe Two', 'two@test.in', 'x', 'SUSPENDED')`,
    );
    await client.query(
      `insert into platform_secrets (key_name, value_encrypted_aes256, encryption_key_version, masked_hint) values
        ('SARVAM_API_KEY', 'super-secret-value-123', 1, '…123')`,
    );
    await client.query(
      `insert into players (id, google_sub_hmac, erased_at) values
        ('33333333-3333-3333-3333-333333333333', 'hmac-a', null),
        ('44444444-4444-4444-4444-444444444444', 'hmac-b', now())`,
    );
    await client.query(
      `insert into game_sessions (id, tenant_id, player_id, game_id, difficulty_seed, status) values
        ('55555555-5555-5555-5555-555555555555', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'perfect-pour', 'seed-1', 'COMPLETED'),
        ('66666666-6666-6666-6666-666666666666', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'perfect-pour', 'seed-2', 'ACTIVE')`,
    );
    await client.query(
      `insert into vouchers (id, tenant_id, player_id, game_id, session_id, code, reward_title, status, redeemed_at, redeemed_by_mode, expires_at) values
        ('77777777-7777-7777-7777-777777777777', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'perfect-pour', '55555555-5555-5555-5555-555555555555', 'CODE01', 'Free chai', 'REDEEMED', now(), 'DASHBOARD', now() + interval '7 days'),
        ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'perfect-pour', '66666666-6666-6666-6666-666666666666', 'CODE02', 'Free chai', 'ACTIVE', null, null, now() + interval '7 days')`,
    );
    const res = await app().request('/v1/admin/overview', { headers: cookie() });
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    const body = adminOverviewSchema.parse(JSON.parse(text));
    expect(body.readiness).toEqual({ pricingConfigured: true, secretsConfigured: ['SARVAM_API_KEY'] });
    expect(body.kpis).toEqual({
      activeTenants: 1,
      suspendedTenants: 1,
      players: 1,
      gameSessionsCompleted: 1,
      vouchersIssued: 2,
      vouchersRedeemed: 1,
    });
    expect(text).not.toContain('super-secret-value-123');
  });
});
