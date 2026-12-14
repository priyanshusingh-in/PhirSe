// Needs Postgres: run with `pnpm test:db`.
import { errorBodySchema, integrationTestResultSchema, type IntegrationTestResult } from '@phirse/shared';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { OpenDb } from '../db/client';
import { seed } from '../db/seed';
import * as schema from '../db/schema';
import { createTestDatabase } from '../db/test-db';
import type { Env } from '../env';
import { consume, ensureSchema, type SqlRunner } from '../rate-limit/hit-log';
import { COOKIE_NAME } from './auth.ts';
import { createAdmin } from './create-admin.ts';
import { createSession, SESSION_ABSOLUTE_SECONDS } from './sessions.ts';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

function firstCall(calls: Call[]): Call {
  const call = calls[0];
  if (!call) throw new Error('expected a fetch call');
  return call;
}

function bodyJson(call: Call): Record<string, unknown> {
  const body = call.init?.body;
  if (typeof body !== 'string') throw new Error('expected a JSON string body');
  return JSON.parse(body) as Record<string, unknown>;
}

/** Replace the global fetch with a stub that records every call. */
function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  });
  return calls;
}

function stubJson(status: number, body: unknown): Call[] {
  return stubFetch(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

/** Both vendors' happy answers, chosen by host. */
function stubVendorSuccess(): Call[] {
  return stubFetch((url) =>
    Promise.resolve(
      new Response(
        JSON.stringify(url.includes('sarvam') ? { choices: [{ message: { content: 'ok' } }] } : { entity: 'collection', count: 0, items: [] }),
        { status: 200 },
      ),
    ),
  );
}

function memorySql(): SqlRunner {
  const db = new DatabaseSync(':memory:');
  return {
    exec: <T extends Record<string, string | number | null>>(query: string, ...params: (string | number)[]) => {
      const rows = db.prepare(query).all(...params) as T[];
      return { toArray: () => rows };
    },
  };
}

/** A fresh app with per-key in-memory rate-limit stores, so each test starts with a clean count. */
function makeApp() {
  const stores = new Map<string, SqlRunner>();
  return createApp({
    openDb: () => openDb,
    hit: (_env, key, rules) => {
      let sql = stores.get(key);
      if (!sql) {
        sql = memorySql();
        ensureSchema(sql);
        stores.set(key, sql);
      }
      return Promise.resolve(consume(sql, rules, Date.now()));
    },
  });
}

let client: pg.Client;
let drop: () => Promise<void>;
let openDb: OpenDb;
let adminOne: string;
let tokenOne: string;
let adminTwo: string;
let tokenTwo: string;

const PASSWORD = 'Correct-horse-battery-1';
const PEPPER = 'test-password-pepper-not-production';
const KEY1 = randomBytes(32).toString('base64');
const KEY2 = randomBytes(32).toString('base64');
const RING1 = { current: 1, keys: { 1: KEY1 } };
const RING2 = { current: 2, keys: { 1: KEY1, 2: KEY2 } };
const RING_WITHOUT_KEY1 = { current: 2, keys: { 2: KEY2 } };
const env: Env = {
  PASSWORD_PEPPER: PEPPER,
  ENCRYPTION_KEYS: JSON.stringify(RING1),
  DEV_MOCK_MODE: 'true',
} as Env;
const env2: Env = { ...env, ENCRYPTION_KEYS: JSON.stringify(RING2) };
const envWithoutKey1: Env = { ...env, ENCRYPTION_KEYS: JSON.stringify(RING_WITHOUT_KEY1) };

const SARVAM_KEY = 'test-sarvam-key-1234567890abcd';
const RAZORPAY_KEY_ID = 'rzp_test_FAKEFAKEFAKE1';
const RAZORPAY_SECRET = 'fake-razorpay-secret-123456';

const cookie = (token: string): Record<string, string> => ({ cookie: `${COOKIE_NAME}=${token}` });

function testRoute(
  target: 'sarvam' | 'razorpay',
  headers: Record<string, string> = cookie(tokenOne),
  requestEnv: Env = env,
  requestApp = makeApp(),
) {
  return requestApp.request(`/v1/admin/integrations/${target}/test`, { method: 'POST', headers }, requestEnv);
}

function putSecret(keyName: string, value: string, requestEnv: Env = env, requestApp = makeApp()) {
  return requestApp.request(
    '/v1/admin/integrations/secrets',
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...cookie(tokenOne) },
      body: JSON.stringify({ keyName, value }),
    },
    requestEnv,
  );
}

function patchSarvam(body: unknown, requestApp = makeApp()) {
  return requestApp.request(
    '/v1/admin/integrations/sarvam',
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', ...cookie(tokenOne) },
      body: JSON.stringify(body),
    },
    env,
  );
}

async function resultOf(response: Response): Promise<IntegrationTestResult> {
  expect(response.status).toBe(200);
  return integrationTestResultSchema.parse(await response.json());
}

async function auditRows(action: string): Promise<{ action: string; target_id: string | null; payload_json: unknown }[]> {
  const res = await client.query<{ action: string; target_id: string | null; payload_json: unknown }>(
    'select action, target_id, payload_json from admin_audit_logs where action = $1 order by created_at',
    [action],
  );
  return res.rows;
}

async function auditCount(): Promise<number> {
  const res = await client.query<{ n: string }>('select count(*) as n from admin_audit_logs');
  const row = res.rows[0];
  if (!row) throw new Error('expected a count');
  return Number(row.n);
}

async function auditText(): Promise<string> {
  const res = await client.query('select * from admin_audit_logs order by created_at');
  return JSON.stringify(res.rows);
}

beforeAll(async () => {
  ({ client, drop } = await createTestDatabase());
  const db = drizzle(client, { schema });
  openDb = async (fn) => fn(db);
  await seed(client, 'help@test.in');
  adminOne = (await createAdmin(db, PEPPER, { email: 'sarvam-tests@test.in', password: PASSWORD })).id;
  tokenOne = await createSession(db, adminOne, new Date());
  adminTwo = (await createAdmin(db, PEPPER, { email: 'second-admin@test.in', password: PASSWORD })).id;
  tokenTwo = await createSession(db, adminTwo, new Date());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(() => drop());

describe('auth on the connection-test routes', () => {
  it('returns 401 UNAUTHENTICATED without calling fetch or writing an audit row', async () => {
    const calls = stubVendorSuccess();
    const auditBefore = await auditCount();
    const db = drizzle(client, { schema });
    const expiredToken = await createSession(db, adminOne, new Date(Date.now() - (SESSION_ABSOLUTE_SECONDS + 60) * 1000));

    for (const target of ['sarvam', 'razorpay'] as const) {
      for (const headers of [{}, { cookie: `${COOKIE_NAME}=garbage` }, { cookie: `${COOKIE_NAME}=${expiredToken}` }]) {
        const res = await testRoute(target, headers);
        expect(res.status, `${target} ${JSON.stringify(headers)}`).toBe(401);
        expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
      }
    }

    expect(calls).toHaveLength(0);
    expect(await auditCount()).toBe(auditBefore);
  });
});

describe('missing secrets', () => {
  it('refuses Sarvam, and Razorpay with only one of its two secrets, without calling the vendor', async () => {
    await client.query('delete from platform_secrets');
    const calls = stubVendorSuccess();
    const auditBefore = await auditCount();

    const sarvam = await testRoute('sarvam');
    expect(sarvam.status).toBe(409);
    expect(errorBodySchema.parse(await sarvam.json()).code).toBe('SECRET_NOT_CONFIGURED');

    expect((await putSecret('RAZORPAY_KEY_ID', RAZORPAY_KEY_ID)).status).toBe(200);
    const onlyId = await testRoute('razorpay');
    expect(onlyId.status).toBe(409);
    expect(errorBodySchema.parse(await onlyId.json()).code).toBe('SECRET_NOT_CONFIGURED');

    await client.query('delete from platform_secrets');
    expect((await putSecret('RAZORPAY_KEY_SECRET', RAZORPAY_SECRET)).status).toBe(200);
    const onlySecret = await testRoute('razorpay');
    expect(onlySecret.status).toBe(409);
    expect(errorBodySchema.parse(await onlySecret.json()).code).toBe('SECRET_NOT_CONFIGURED');

    expect(calls).toHaveLength(0);
    // The two PUT audit rows are the only new ones.
    expect(await auditCount()).toBe(auditBefore + 2);
  });
});

describe('Sarvam connection test', () => {
  it('decrypts the saved key, sends it once, follows the saved model and audits only the result', async () => {
    await client.query('delete from platform_secrets');
    expect((await putSecret('SARVAM_API_KEY', SARVAM_KEY)).status).toBe(200);
    const calls = stubJson(200, { choices: [{ message: { content: 'ok' } }] });

    const result = await resultOf(await testRoute('sarvam'));
    expect(result).toEqual({ ok: true });

    expect(calls).toHaveLength(1);
    const call = firstCall(calls);
    expect(call.url).toBe('https://api.sarvam.ai/v2/chat/completions');
    expect(new Headers(call.init?.headers).get('api-subscription-key')).toBe(SARVAM_KEY);
    expect(bodyJson(call).model).toBe('sarvam-105b');

    const rows = (await auditRows('INTEGRATION_TESTED')).filter((row) => row.target_id === 'sarvam');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload_json).toEqual({ ok: true });
    const text = await auditText();
    expect(text).not.toContain(SARVAM_KEY);
    expect(text).not.toContain('abcd');
  });

  it('sends the model that the Sarvam settings hold', async () => {
    expect((await patchSarvam({ model: 'sarvam-105b-conversations' })).status).toBe(200);
    const calls = stubJson(200, { choices: [{ message: { content: 'ok' } }] });
    expect(await resultOf(await testRoute('sarvam'))).toEqual({ ok: true });
    const body = bodyJson(firstCall(calls));
    expect(body.model).toBe('sarvam-105b-conversations');
    expect('reasoning_effort' in body).toBe(false);
  });

  it('answers 200 with a fixed reason for a refused key and for an unreachable vendor', async () => {
    stubJson(403, { error: { code: 'invalid_api_key_error' } });
    const refused = await resultOf(await testRoute('sarvam'));
    expect(refused).toEqual({ ok: false, reason: 'REJECTED_KEY' });
    expect((await auditRows('INTEGRATION_TESTED')).at(-1)?.payload_json).toEqual({ ok: false, reason: 'REJECTED_KEY' });

    vi.unstubAllGlobals();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
    const unreachable = await resultOf(await testRoute('sarvam'));
    expect(unreachable).toEqual({ ok: false, reason: 'UNREACHABLE' });
  });

  it('works whether Sarvam is enabled or not', async () => {
    stubJson(200, { choices: [{ message: { content: 'ok' } }] });
    expect((await patchSarvam({ enabled: false })).status).toBe(200);
    expect(await resultOf(await testRoute('sarvam'))).toEqual({ ok: true });
    expect((await patchSarvam({ enabled: true })).status).toBe(200);
    expect(await resultOf(await testRoute('sarvam'))).toEqual({ ok: true });
  });
});

describe('Razorpay connection test', () => {
  it('sends Basic auth once and audits only the result', async () => {
    await client.query('delete from platform_secrets');
    expect((await putSecret('RAZORPAY_KEY_ID', RAZORPAY_KEY_ID)).status).toBe(200);
    expect((await putSecret('RAZORPAY_KEY_SECRET', RAZORPAY_SECRET)).status).toBe(200);
    const calls = stubJson(200, { entity: 'collection', count: 0, items: [] });

    expect(await resultOf(await testRoute('razorpay'))).toEqual({ ok: true });

    expect(calls).toHaveLength(1);
    const call = firstCall(calls);
    expect(call.url).toBe('https://api.razorpay.com/v1/orders?count=1');
    expect(call.init?.method).toBe('GET');
    expect(new Headers(call.init?.headers).get('authorization')).toBe(
      `Basic ${btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_SECRET}`)}`,
    );

    const rows = (await auditRows('INTEGRATION_TESTED')).filter((row) => row.target_id === 'razorpay');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload_json).toEqual({ ok: true });
    const text = await auditText();
    expect(text).not.toContain(RAZORPAY_KEY_ID);
    expect(text).not.toContain(RAZORPAY_SECRET);
  });

  it('answers 200 with a fixed reason for a refused key and for an unreachable vendor', async () => {
    stubJson(401, { error: { description: 'authentication failed' } });
    expect(await resultOf(await testRoute('razorpay'))).toEqual({ ok: false, reason: 'REJECTED_KEY' });
    expect((await auditRows('INTEGRATION_TESTED')).at(-1)?.payload_json).toEqual({ ok: false, reason: 'REJECTED_KEY' });

    vi.unstubAllGlobals();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
    expect(await resultOf(await testRoute('razorpay'))).toEqual({ ok: false, reason: 'UNREACHABLE' });
  });
});

describe('key rotation', () => {
  it('still decrypts an older key version and, without it, fails generically without calling the vendor', async () => {
    await client.query('delete from platform_secrets');
    expect((await putSecret('SARVAM_API_KEY', SARVAM_KEY, env)).status).toBe(200);

    const calls = stubJson(200, { choices: [{ message: { content: 'ok' } }] });
    expect(await resultOf(await testRoute('sarvam', cookie(tokenOne), env2))).toEqual({ ok: true });
    expect(new Headers(firstCall(calls).init?.headers).get('api-subscription-key')).toBe(SARVAM_KEY);

    vi.unstubAllGlobals();
    const lostCalls = stubJson(200, { choices: [{ message: { content: 'ok' } }] });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await testRoute('sarvam', cookie(tokenOne), envWithoutKey1);
    expect(res.status).toBe(500);
    expect(errorBodySchema.parse(await res.json()).code).toBe('INTERNAL_ERROR');
    expect(lostCalls).toHaveLength(0);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(SARVAM_KEY);
  });
});

describe('redirect safety', () => {
  it('treats a redirect as UNEXPECTED_RESPONSE and never follows it', async () => {
    expect((await putSecret('RAZORPAY_KEY_ID', RAZORPAY_KEY_ID)).status).toBe(200);
    expect((await putSecret('RAZORPAY_KEY_SECRET', RAZORPAY_SECRET)).status).toBe(200);
    const calls = stubFetch(() =>
      Promise.resolve(new Response(null, { status: 302, headers: { location: 'https://evil.example/' } })),
    );
    expect(await resultOf(await testRoute('razorpay'))).toEqual({ ok: false, reason: 'UNEXPECTED_RESPONSE' });
    expect(calls).toHaveLength(1);
    expect(firstCall(calls).init?.redirect).toBe('manual');
  });
});

describe('rate limit', () => {
  it('allows ten tests per admin, refuses the eleventh and leaves a second admin unaffected', async () => {
    expect((await putSecret('SARVAM_API_KEY', SARVAM_KEY)).status).toBe(200);
    expect((await putSecret('RAZORPAY_KEY_ID', RAZORPAY_KEY_ID)).status).toBe(200);
    expect((await putSecret('RAZORPAY_KEY_SECRET', RAZORPAY_SECRET)).status).toBe(200);
    stubVendorSuccess();
    const app = makeApp();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      const target = i % 2 === 0 ? 'sarvam' : 'razorpay';
      statuses.push((await testRoute(target, cookie(tokenOne), env, app)).status);
    }
    expect(statuses).toEqual(Array(10).fill(200));
    const auditBefore = await auditCount();

    const eleventh = await testRoute('sarvam', cookie(tokenOne), env, app);
    expect(eleventh.status).toBe(429);
    expect(errorBodySchema.parse(await eleventh.json()).code).toBe('RATE_LIMITED');
    expect(eleventh.headers.get('retry-after')).toBeTruthy();
    expect(await auditCount()).toBe(auditBefore);

    const secondAdmin = await testRoute('sarvam', cookie(tokenTwo), env, app);
    expect(secondAdmin.status).toBe(200);
  });
});

describe('no secret in logs', () => {
  it('keeps both keys out of every console method for success and failure', async () => {
    expect((await putSecret('SARVAM_API_KEY', SARVAM_KEY)).status).toBe(200);
    expect((await putSecret('RAZORPAY_KEY_ID', RAZORPAY_KEY_ID)).status).toBe(200);
    expect((await putSecret('RAZORPAY_KEY_SECRET', RAZORPAY_SECRET)).status).toBe(200);

    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const spies = [log, error, warn, info];
    try {
      stubJson(200, { choices: [{ message: { content: 'ok' } }] });
      expect(await resultOf(await testRoute('sarvam'))).toEqual({ ok: true });
      stubJson(200, { entity: 'collection' });
      expect(await resultOf(await testRoute('razorpay'))).toEqual({ ok: true });
      stubJson(403, { error: { message: 'SECRET-ECHO-12345' } });
      expect(await resultOf(await testRoute('sarvam'))).toEqual({ ok: false, reason: 'REJECTED_KEY' });
      stubJson(401, { error: { message: 'SECRET-ECHO-12345' } });
      expect(await resultOf(await testRoute('razorpay'))).toEqual({ ok: false, reason: 'REJECTED_KEY' });

      const output = JSON.stringify(spies.map((spy) => spy.mock.calls));
      for (const secret of [SARVAM_KEY, RAZORPAY_KEY_ID, RAZORPAY_SECRET, 'SECRET-ECHO']) {
        expect(output).not.toContain(secret);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
