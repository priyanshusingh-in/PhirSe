// Maintenance, repairs and limits through the real routes and jobs: retention, erasure that isolates a failure,
// plan reminders, owner and Super-Admin repairs, suspended cafes, health and the cafe-page limit.
// Needs Postgres: run with `pnpm test:db`.
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createApp } from './app';
import { createAdmin } from './admin/create-admin.ts';
import { createSession } from './admin/sessions.ts';
import { pgOpenDb } from './db/client';
import * as schema from './db/schema';
import { seed } from './db/seed';
import { createTestDatabase } from './db/test-db';
import type { AppDeps, Env } from './env';
import { purgeDeletedPlayers } from './privacy/purge';
import { pruneExpired } from './retention';
import { sendPlanReminders } from './owner/plan-reminders';
import { SUSPENDED_TEXT } from '@phirse/shared';

let client: pg.Client;
let drop: () => Promise<void>;
let dbUrl = '';
const database = () => drizzle(client, { schema });
let app: ReturnType<typeof createApp>;

const env = {
  DEV_MOCK_MODE: 'true',
  PASSWORD_PEPPER: 'p',
  STAFF_PIN_PEPPER: 's',
  PLAYER_HMAC_PEPPER: 'player-pepper',
  PLAYER_ORIGIN: 'http://localhost:5173',
  DASHBOARD_ORIGIN: 'http://dash.test',
  ENCRYPTION_KEYS: '{"current":1,"keys":{"1":"sYQvmtnGce6fPQ2nN6wseForZYs9/H+bBWo/HQVbhb8="}}',
} as unknown as Env;

const DAY_MS = 24 * 60 * 60 * 1000;
// A fixed clock: the database and this machine disagree on the time, so every date here is passed in.
const NOW = new Date('2026-06-30T12:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY_MS);
const ahead = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

/** A verdict for the rate limiter: refuse, or allow. */
const verdict = (refuse: boolean) => Promise.resolve(refuse ? { allowed: false as const, retryAfterSeconds: 60 } : { allowed: true as const });

const deps = (hit: AppDeps['hit'] = () => verdict(false)): AppDeps => ({
  openDb: () => pgOpenDb(dbUrl),
  hit,
});

const count = async (sql: string, params: unknown[] = []) => (await client.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0;

async function insertTenant(
  slug: string,
  extra: { status?: string; verified?: boolean; paidUntil?: string | null; pinHash?: string | null } = {},
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into tenants (name, slug, owner_email, password_hash, email_verified_at, status, plan_paid_until, staff_pin_hash)
     values ($1, $1, $1 || '@test.in', 'x', $2, $3, $4, $5) returning id`,
    [slug, extra.verified === false ? null : NOW, extra.status ?? 'ACTIVE', extra.paidUntil ?? null, extra.pinHash ?? null],
  );
  return rows[0]?.id ?? '';
}

async function insertPlayer(sub: string, deleteRequestedAt: Date | null = null): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'insert into players (google_sub_hmac, delete_requested_at) values ($1, $2) returning id',
    [sub, deleteRequestedAt],
  );
  return rows[0]?.id ?? '';
}

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  dbUrl = url;
  app = createApp(deps());
  await seed(client, 'help@test.in');
  await client.query('update platform_config set is_platform_live = true');
});
afterAll(() => drop());

describe('retention', () => {
  it('prunes expired tokens and sessions, old lockouts and abandoned games; a game a voucher names keeps its row', async () => {
    const tenant = await insertTenant('retain-cafe');
    const player = await insertPlayer('retain-player');
    await client.query(
      `insert into email_tokens (tenant_id, purpose, token_hash, expires_at) values ($1, 'VERIFY', 'expired-token', $2), ($1, 'VERIFY', 'live-token', $3)`,
      [tenant, ago(0.04), ahead(1)],
    );
    await client.query(
      `insert into player_sessions (player_id, token_hash, expires_at) values ($1, 'expired-session', $2), ($1, 'live-session', $3)`,
      [player, ago(0.04), ahead(1)],
    );
    await client.query(`insert into pin_lockouts (tenant_id, locked_at) values ($1, $2), ($1, $3)`, [tenant, ago(31), ago(2)]);

    const session = (status: string, telemetry: string | null) =>
      client.query<{ id: string }>(
        `insert into game_sessions (tenant_id, player_id, game_id, difficulty_seed, status, started_at, telemetry_json)
         values ($1, $2, 'perfect-pour', 'seed', $3, $4, $5::jsonb) returning id`,
        [tenant, player, status, ago(31), telemetry],
      );
    await session('ACTIVE', '{"frames":1}');
    const withVoucher = (await session('ACTIVE', '{"frames":2}')).rows[0]?.id;
    await session('COMPLETED', '{"frames":3}');
    await client.query(
      `insert into vouchers (tenant_id, player_id, game_id, session_id, code, reward_title, expires_at)
       values ($1, $2, 'perfect-pour', $3, 'RETAIN001', 'Free chai', $4)`,
      [tenant, player, withVoucher, ahead(1)],
    );

    const counts = await pruneExpired(database(), NOW);

    expect(counts).toEqual({
      emailTokens: 1,
      playerSessions: 1,
      pinLockouts: 1,
      gameSessionsDeleted: 1,
      gameSessionsTelemetryCleared: 1,
    });
    expect(await count(`select count(*)::int as n from email_tokens where token_hash = 'live-token'`)).toBe(1);
    expect(await count(`select count(*)::int as n from game_sessions where telemetry_json = '{"frames":1}'::jsonb`)).toBe(0);
    const kept = await client.query<{ telemetry_json: unknown; status: string }>(
      'select telemetry_json, status from game_sessions where id = $1',
      [withVoucher],
    );
    expect(kept.rows[0]).toEqual({ telemetry_json: null, status: 'ACTIVE' });
    expect(await count(`select count(*)::int as n from game_sessions where status = 'COMPLETED'`)).toBe(1);
  });
});

describe('erasure isolation', () => {
  it('erases the other due players when one fails, and leaves the failed one for the next run', async () => {
    const bad = await insertPlayer('isolate-bad', ago(31));
    const good = await insertPlayer('isolate-good', ago(31));
    await client.query(
      `create or replace function fail_erasure() returns trigger language plpgsql as $$
       begin if new.id = '${bad}' then raise exception 'boom'; end if; return new; end $$`,
    );
    await client.query('create trigger fail_erasure before update on players for each row execute function fail_erasure()');
    try {
      expect(await purgeDeletedPlayers(database(), NOW)).toBe(1);
    } finally {
      await client.query('drop trigger fail_erasure on players');
      await client.query('drop function fail_erasure()');
    }
    expect(await count('select count(*)::int as n from players where id = $1 and erased_at is not null', [good])).toBe(1);
    expect(await count('select count(*)::int as n from players where id = $1 and erased_at is null', [bad])).toBe(1);
  });
});

describe('plan reminders', () => {
  it('sends the lapse-soon mail once and the grace mail once, and skips a cafe outside both windows', async () => {
    const soon = await insertTenant('soon-cafe', { paidUntil: '2026-07-02' });
    const grace = await insertTenant('grace-cafe', { paidUntil: '2026-06-28' });
    const later = await insertTenant('later-cafe', { paidUntil: '2026-07-20' });

    expect(await sendPlanReminders(deps(), env, database(), NOW)).toBe(2);
    expect(await sendPlanReminders(deps(), env, database(), NOW)).toBe(0);

    const marks = await client.query<{ id: string; soon: string | null; grace: string | null }>(
      `select id, to_char(plan_reminder_soon_for, 'YYYY-MM-DD') as soon, to_char(plan_reminder_grace_for, 'YYYY-MM-DD') as grace
       from tenants where id = any($1::uuid[])`,
      [[soon, grace, later]],
    );
    const byId = new Map(marks.rows.map((row) => [row.id, row]));
    expect(byId.get(soon)).toMatchObject({ soon: '2026-07-02', grace: null });
    expect(byId.get(grace)).toMatchObject({ soon: null, grace: '2026-06-28' });
    expect(byId.get(later)).toMatchObject({ soon: null, grace: null });
  });

  it('sends nothing and records nothing while the owner-mail budget is spent, so the next run can send it', async () => {
    const tenant = await insertTenant('budget-reminder-cafe', { paidUntil: '2026-07-01' });
    const refused = deps(() => verdict(true));

    expect(await sendPlanReminders(refused, env, database(), NOW)).toBe(0);
    expect(await count('select count(*)::int as n from tenants where id = $1 and plan_reminder_soon_for is null', [tenant])).toBe(1);
    expect(await sendPlanReminders(deps(), env, database(), NOW)).toBe(1);
  });
});

describe('owner verification resend', () => {
  const registration = { cafeName: 'Resend Cafe', slug: 'resend-cafe', email: 'resend@test.in', password: 'long-enough-password' };

  it('sends a fresh link to an unconfirmed owner, and refuses once confirmed or over the owner-mail budget', async () => {
    const created = await app.request(
      '/v1/owner/auth/register',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration) },
      env,
    );
    expect(created.status).toBe(201);
    const cookie = (created.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const verifyLinks = `select count(*)::int as n from email_tokens et join tenants t on t.id = et.tenant_id
      where t.slug = 'resend-cafe' and et.purpose = 'VERIFY'`;
    const before = await count(verifyLinks);
    const resend = (target: typeof app) =>
      target.request('/v1/owner/auth/resend-verification', { method: 'POST', headers: { cookie } }, env);

    const sent = await resend(app);
    expect(sent.status).toBe(200);
    expect(await count(verifyLinks)).toBe(before + 1);

    const budgeted = createApp(deps((_env, key) => verdict(key.startsWith('owner-mail'))));
    const refused = await resend(budgeted);
    expect(refused.status).toBe(429);
    expect((await refused.json<{ code: string }>()).code).toBe('RATE_LIMITED');

    await client.query(`update tenants set email_verified_at = now() where slug = 'resend-cafe'`);
    const confirmed = await resend(app);
    expect(confirmed.status).toBe(409);
    expect((await confirmed.json<{ code: string }>()).code).toBe('CONFLICT');
  });
});

describe('suspended cafes', () => {
  it('refuses a plan purchase with the suspended message, not a plan message', async () => {
    const created = await app.request(
      '/v1/owner/auth/register',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cafeName: 'Held Cafe', slug: 'held-cafe', email: 'held@test.in', password: 'long-enough-password' }),
      },
      env,
    );
    const cookie = (created.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    await client.query(`update tenants set status = 'SUSPENDED' where slug = 'held-cafe'`);

    const res = await app.request(
      '/v1/owner/billing/subscribe',
      { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ expectedFinalPaise: 0 }) },
      env,
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: 'FORBIDDEN', message: SUSPENDED_TEXT });
  });
});

describe('super-admin repairs', () => {
  it('moves a paid-until date, changes the owner email, resends verification, and shows payment orders, each audited', async () => {
    const admin = await createAdmin(database(), 'admin-pepper', { email: 'repairs@test.in', password: 'a-good-admin-password-2026' });
    const token = await createSession(database(), admin.id, new Date());
    const cookie = `phirse_admin=${token}`;
    const tenant = await insertTenant('repair-cafe', { verified: false });
    const json = (method: string, path: string, body?: unknown) =>
      app.request(
        `/v1/admin/tenants/${tenant}${path}`,
        { method, headers: { 'content-type': 'application/json', cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
        env,
      );

    expect((await json('PATCH', '/paid-until', { paidUntil: '2026-08-01' })).status).toBe(200);
    expect((await json('PATCH', '/paid-until', { paidUntil: 'next week' })).status).toBe(400);
    expect(await count(`select count(*)::int as n from tenants where id = $1 and plan_paid_until = '2026-08-01'`, [tenant])).toBe(1);

    const changed = await json('PATCH', '/owner-email', { ownerEmail: 'new-owner@test.in' });
    expect(changed.status).toBe(200);
    expect(await count(`select count(*)::int as n from tenants where id = $1 and owner_email = 'new-owner@test.in' and email_verified_at is null`, [tenant])).toBe(1);

    // The old password is gone and the new address was sent a link to set one.
    expect(await count(`select count(*)::int as n from email_tokens where tenant_id = $1 and purpose = 'RESET' and used_at is null`, [tenant])).toBe(1);
    expect((await json('POST', '/resend-verification', {})).status).toBe(200);
    expect(await count(`select count(*)::int as n from email_tokens where tenant_id = $1 and purpose = 'VERIFY'`, [tenant])).toBeGreaterThan(0);

    await client.query(
      `insert into payment_orders (tenant_id, amount_paise, status) values ($1, 49900, 'CREATED')`,
      [tenant],
    );
    const payments = await json('GET', '/payments');
    expect(payments.status).toBe(200);
    expect((await payments.json<{ orders: unknown[] }>()).orders).toHaveLength(1);

    const actions = await client.query<{ action: string }>('select action from admin_audit_logs where target_id = $1', [tenant]);
    expect(actions.rows.map((row) => row.action).sort()).toEqual([
      'TENANT_OWNER_EMAIL_CHANGED',
      'TENANT_PAID_UNTIL_SET',
      'TENANT_VERIFY_RESENT',
    ]);
  });
});

describe('health and limits', () => {
  it('answers /health with 200 when the database answers', async () => {
    const res = await app.request('/health', {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('limits the public cafe page by IP', async () => {
    await insertTenant('limited-cafe');
    const limited = createApp(deps((_env, key) => verdict(key.startsWith('tenant:ip'))));
    const res = await limited.request('/v1/play/tenants/limited-cafe', {}, env);
    expect(res.status).toBe(429);
    expect((await res.json<{ code: string }>()).code).toBe('RATE_LIMITED');
  });
});
