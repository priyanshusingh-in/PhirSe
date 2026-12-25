// Owner account mail through the real routes: a failed send gives a clean error and leaves nothing behind, so a retry works.
// Needs Postgres: run with `pnpm test:db`.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { pgOpenDb } from '../db/client';
import { seed } from '../db/seed';
import { createTestDatabase } from '../db/test-db';
import type { AppDeps, Env } from '../env';
import { devOutbox } from '../providers';
import { SendError } from '../providers/types';
import type pg from 'pg';

let client: pg.Client;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let dbUrl = '';

const env = {
  DEV_MOCK_MODE: 'true',
  PASSWORD_PEPPER: 'p',
  STAFF_PIN_PEPPER: 's',
  PLAYER_HMAC_PEPPER: 'player-pepper',
  PLAYER_ORIGIN: 'http://localhost:5173',
  DASHBOARD_ORIGIN: 'http://dash.test',
  ENCRYPTION_KEYS: '{"current":1,"keys":{"1":"sYQvmtnGce6fPQ2nN6wseForZYs9/H+bBWo/HQVbhb8="}}',
} as unknown as Env;

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  dbUrl = url;
  const deps: AppDeps = { openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) };
  app = createApp(deps);
  await seed(client, 'help@test.in');
  await client.query('update platform_config set is_platform_live = true');
});
afterAll(() => drop());

async function send(path: string, body: unknown) {
  const response = await app.request(
    path,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env,
  );
  return { status: response.status, body: await response.json<{ code?: string; ok?: boolean }>() };
}

const count = async (sql: string, params: unknown[]) => (await client.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0;

const registration = {
  cafeName: 'Retry Cafe',
  slug: 'retry-cafe',
  email: 'retry-cafe@test.in',
  password: 'long-enough-password',
};

describe('owner account mail', () => {
  it('a failed register send gives a clean error, creates no account, and a retry succeeds', async () => {
    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError('unknown', 'timeout');
    });

    const failed = await send('/v1/owner/auth/register', registration);

    expect(failed.status).toBe(502);
    expect(failed.body.code).toBe('MESSAGE_NOT_SENT');
    expect(await count('select count(*)::int as n from tenants where slug = $1', [registration.slug])).toBe(0);
    expect(await count('select count(*)::int as n from email_tokens', [])).toBe(0);

    const retried = await send('/v1/owner/auth/register', registration);
    expect(retried.status).toBe(201);
    expect(await count('select count(*)::int as n from email_tokens', [])).toBe(1);
    vi.restoreAllMocks();
  });

  it('a failed reset send leaves no reset link, and asking again works', async () => {
    const created = await send('/v1/owner/auth/register', { ...registration, slug: 'reset-cafe', email: 'reset-cafe@test.in' });
    expect(created.status).toBe(201);
    const resets = `select count(*)::int as n from email_tokens et join tenants t on t.id = et.tenant_id
      where t.slug = 'reset-cafe' and et.purpose = 'RESET'`;
    const before = await count(resets, []);
    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError('unknown', 'timeout');
    });

    const failed = await send('/v1/owner/auth/forgot-password', { email: 'reset-cafe@test.in' });

    expect(failed.status).toBe(502);
    expect(failed.body.code).toBe('MESSAGE_NOT_SENT');
    expect(await count(resets, [])).toBe(before);

    const retried = await send('/v1/owner/auth/forgot-password', { email: 'reset-cafe@test.in' });
    expect(retried).toEqual({ status: 200, body: { ok: true } });
    expect(await count(resets, [])).toBe(before + 1);
    vi.restoreAllMocks();
  });
});

describe('the owner mail budget', () => {
  it('sends 15 verification emails in a rolling day and refuses the 16th with a clear message, creating no account', async () => {
    const seen: { key: string; rules: unknown }[] = [];
    const used = new Map<string, number>();
    const budgeted = createApp({
      openDb: () => pgOpenDb(dbUrl),
      hit: (_env, key, rules) => {
        seen.push({ key, rules });
        // Only the owner mail budget is counted here; the other limits are not under test.
        if (!key.startsWith('owner-mail')) return Promise.resolve({ allowed: true });
        const n = used.get(key) ?? 0;
        if (n >= (rules[0]?.limit ?? 0)) return Promise.resolve({ allowed: false, retryAfterSeconds: 3600 });
        used.set(key, n + 1);
        return Promise.resolve({ allowed: true });
      },
    });
    const register = (i: number) =>
      budgeted.request(
        '/v1/owner/auth/register',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...registration,
            cafeName: `Budget ${String(i)}`,
            slug: `budget-${String(i)}`,
            email: `budget-${String(i)}@test.in`,
          }),
        },
        env,
      );

    for (let i = 1; i <= 15; i += 1) expect((await register(i)).status).toBe(201);
    expect(seen.find((hit) => hit.key.startsWith('owner-mail'))?.rules).toEqual([{ limit: 15, windowSeconds: 86_400 }]);

    const refused = await register(16);
    expect(refused.status).toBe(429);
    const body = await refused.json<{ code: string; message: string }>();
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.message).toMatch(/today/);
    expect(refused.headers.get('retry-after')).toBe('3600');
    expect(await count('select count(*)::int as n from tenants where slug = $1', ['budget-16'])).toBe(0);

    // Once the budget is spent, the answers must not reveal which emails have accounts.
    const taken = await register(1);
    expect(taken.status).toBe(429);
    const forgot = (email: string) =>
      budgeted.request(
        '/v1/owner/auth/forgot-password',
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) },
        env,
      );
    const known = await forgot('budget-1@test.in');
    const unknown = await forgot('nobody-here@test.in');
    expect(known.status).toBe(200);
    expect(await known.json()).toEqual({ ok: true });
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ ok: true });
    // Recovery has its own share, so the spent sign-up budget did not stop the reset mail.
    expect(used.get('owner-mail:reset')).toBe(1);
    // One cafe can never take the whole reset share.
    expect(seen.find((hit) => hit.key.startsWith('reset-cafe:'))?.rules).toEqual([
      { limit: 2, windowSeconds: 1800 },
      { limit: 3, windowSeconds: 86_400 },
    ]);
  }, 60_000);
});
