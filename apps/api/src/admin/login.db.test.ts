// Needs Postgres: run with `pnpm test:db`.
import { errorBodySchema } from '@phirse/shared';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { decrypt, parseKeyRing, unpackEncrypted } from '../crypto';
import { pgOpenDb } from '../db/client';
import { createTestDatabase } from '../db/test-db';
import type { Env } from '../env';
import { consume, ensureSchema, type SqlRunner } from '../rate-limit/hit-log';
import { createAdmin } from './create-admin';
import { seed } from '../db/seed';
import { matchTotpStep, totpCode } from './totp';

const PASSWORD = 'Correct-horse-battery-1';
const PEPPER = 'test-password-pepper-not-production';
const KEY = randomBytes(32).toString('base64');
const ENCRYPTION_KEYS = JSON.stringify({ current: 1, keys: { 1: KEY } });
const env = { PASSWORD_PEPPER: PEPPER, ENCRYPTION_KEYS, DEV_MOCK_MODE: 'true' } as Env;
const TEST_NOW = 1_700_000_000_000;

function memorySql(): SqlRunner {
  const db = new DatabaseSync(':memory:');
  return {
    exec: <T extends Record<string, string | number | null>>(query: string, ...params: (string | number)[]) => {
      const rows = db.prepare(query).all(...params) as T[];
      return { toArray: () => rows };
    },
  };
}

function makeApp(url: string) {
  const stores = new Map<string, SqlRunner>();
  const app = createApp({
    openDb: () => pgOpenDb(url),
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
  return app;
}

function jsonRequest(path: string, body: unknown, ip = '203.0.113.7'): Request {
  return new Request(`http://localhost/v1/admin${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

function cookieFrom(response: Response): string {
  const cookie = response.headers.get('set-cookie');
  if (!cookie) throw new Error('expected Set-Cookie');
  return cookie.split(';', 1)[0] ?? '';
}

async function parsedError(response: Response): Promise<{ code: string; message: string }> {
  return errorBodySchema.parse(await response.json());
}

let url: string;
let client: pg.Client;
let drop: () => Promise<void>;
let adminCounter = 0;

beforeAll(async () => {
  ({ url, client, drop } = await createTestDatabase());
  await seed(client, 'support@test.in');
  vi.useFakeTimers();
  vi.setSystemTime(TEST_NOW);
});
beforeEach(() => vi.setSystemTime(TEST_NOW));
afterAll(async () => {
  vi.useRealTimers();
  await drop();
});

async function makeAdmin(email = `login-${String(++adminCounter)}@test.in`, password = PASSWORD): Promise<string> {
  const result = await pgOpenDb(url)((db) => createAdmin(db, PEPPER, { email, password }));
  return result.id;
}

async function startEnrol(app: ReturnType<typeof makeApp>, email: string, password = PASSWORD): Promise<{ secret: string; otpauthUri: string }> {
  const response = await app.request(jsonRequest('/auth/enrol/start', { email, password }), {}, env);
  expect(response.status).toBe(200);
  expect(response.headers.has('set-cookie')).toBe(false);
  return response.json<{ secret: string; otpauthUri: string }>();
}

async function wrongTotp(secret: string): Promise<string> {
  for (let candidate = 0; candidate < 1_000_000; candidate++) {
    const code = String(candidate).padStart(6, '0');
    if (await matchTotpStep(secret, code, Date.now()) === null) return code;
  }
  throw new Error('could not find a non-matching TOTP');
}

async function enrol(app: ReturnType<typeof makeApp>, email: string): Promise<{ secret: string; recoveryCodes: string[]; cookie: string }> {
  const { secret } = await startEnrol(app, email);
  const code = await totpCode(secret, Date.now());
  const response = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code }), {}, env);
  expect(response.status).toBe(200);
  const cookie = cookieFrom(response);
  const body = await response.json<{ admin: { id: string; email: string }; recoveryCodes: string[] }>();
  expect(body.recoveryCodes).toHaveLength(10);
  return { secret, recoveryCodes: body.recoveryCodes, cookie };
}

describe('Super-Admin enrolment and sign-in', () => {
  it('starts enrolment, stores only encrypted secret, and replaces an unconfirmed secret', async () => {
    const app = makeApp(url);
    const email = `start-${String(++adminCounter)}@test.in`;
    const id = await makeAdmin(email);
    const first = await startEnrol(app, email);
    expect(first.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(first.otpauthUri).toBe(`otpauth://totp/PhirSe:${encodeURIComponent(email)}?secret=${first.secret}&issuer=PhirSe&algorithm=SHA1&digits=6&period=30`);
    const firstRow = await client.query<{ totp_secret_encrypted: string; totp_enabled_at: Date | null }>(
      'select totp_secret_encrypted, totp_enabled_at from admins where id = $1', [id],
    );
    expect(firstRow.rows[0]?.totp_secret_encrypted).toBeTruthy();
    expect(firstRow.rows[0]?.totp_secret_encrypted).not.toContain(first.secret);
    expect(await decrypt(parseKeyRing(ENCRYPTION_KEYS), unpackEncrypted(firstRow.rows[0]?.totp_secret_encrypted ?? ''))).toBe(first.secret);
    expect(firstRow.rows[0]?.totp_enabled_at).toBeNull();

    const again = await startEnrol(app, email);
    expect(again.secret).not.toBe(first.secret);
    const secondStored = await client.query<{ totp_secret_encrypted: string }>(
      'select totp_secret_encrypted from admins where id = $1', [id],
    );
    expect(await decrypt(parseKeyRing(ENCRYPTION_KEYS), unpackEncrypted(secondStored.rows[0]?.totp_secret_encrypted ?? ''))).toBe(again.secret);
  });

  it('gives identical credential errors for wrong password and unknown email; wrong password stores nothing', async () => {
    const app = makeApp(url);
    const email = `credential-${String(++adminCounter)}@test.in`;
    await makeAdmin(email);
    const wrong = await app.request(jsonRequest('/auth/enrol/start', { email, password: 'wrong-password-123' }), {}, env);
    const unknown = await app.request(jsonRequest('/auth/enrol/start', { email: 'absent@example.com', password: 'wrong-password-123' }), {}, env);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.headers.has('set-cookie')).toBe(false);
    expect(unknown.headers.has('set-cookie')).toBe(false);
    const wrongText = await wrong.clone().text();
    const unknownText = await unknown.clone().text();
    expect(wrongText).toBe(unknownText);
    expect(await parsedError(wrong)).toEqual({ code: 'INVALID_CREDENTIALS', message: 'Email, password or code is wrong' });
    for (const text of [wrongText, unknownText]) {
      expect(text).not.toContain('password_hash');
      expect(text).not.toContain('totp_secret');
      expect(text).not.toContain(PEPPER);
    }
    const row = await client.query<{ totp_secret_encrypted: string | null }>('select totp_secret_encrypted from admins where email = $1', [email]);
    expect(row.rows[0]?.totp_secret_encrypted).toBeNull();
  });

  it('confirms enrolment, starts a session, and allows only one confirmation', async () => {
    const app = makeApp(url);
    const email = `confirm-${String(++adminCounter)}@test.in`;
    const id = await makeAdmin(email);
    const { secret } = await startEnrol(app, email);
    const wrong = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code: await wrongTotp(secret) }), {}, env);
    expect(wrong.status).toBe(401);
    expect(wrong.headers.has('set-cookie')).toBe(false);
    const stillUnenrolled = await client.query<{ totp_enabled_at: Date | null }>('select totp_enabled_at from admins where id = $1', [id]);
    expect(stillUnenrolled.rows[0]?.totp_enabled_at).toBeNull();

    const code = await totpCode(secret, Date.now());
    const response = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code }), {}, env);
    expect(response.status).toBe(200);
    const cookie = cookieFrom(response);
    const body = await response.json<{ admin: { id: string; email: string }; recoveryCodes: string[] }>();
    expect(body.admin).toEqual({ id, email });
    expect(body.recoveryCodes).toHaveLength(10);
    const row = await client.query<{ totp_enabled_at: Date | null; totp_last_step: number; recovery_code_hashes: string[] }>(
      'select totp_enabled_at, totp_last_step, recovery_code_hashes from admins where id = $1', [id],
    );
    expect(row.rows[0]?.totp_enabled_at).not.toBeNull();
    expect(row.rows[0]?.totp_last_step).toBe(Math.floor(Date.now() / 30_000));
    expect(row.rows[0]?.recovery_code_hashes).toHaveLength(10);
    for (const plain of body.recoveryCodes) expect(row.rows[0]?.recovery_code_hashes).not.toContain(plain);
    const me = await app.request('/v1/admin/auth/me', { headers: { cookie } }, env);
    expect(me.status).toBe(200);

    for (const path of ['/auth/enrol/start', '/auth/enrol/confirm']) {
      const conflict = await app.request(jsonRequest(path, { email, password: PASSWORD, code }), {}, env);
      expect(conflict.status).toBe(409);
      expect((await parsedError(conflict)).code).toBe('CONFLICT');
    }
  });

  it('returns conflict when confirm is attempted without an enrolment secret', async () => {
    const app = makeApp(url);
    const email = `no-start-${String(++adminCounter)}@test.in`;
    await makeAdmin(email);
    const response = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code: '123456' }), {}, env);
    expect(response.status).toBe(409);
    expect((await parsedError(response)).code).toBe('CONFLICT');
  });

  it('requires enrolment and a code, rejects bad credentials/codes, then signs in with a fresh code', async () => {
    const app = makeApp(url);
    const unEnrolled = `unenrolled-${String(++adminCounter)}@test.in`;
    await makeAdmin(unEnrolled);
    const noTotp = await app.request(jsonRequest('/auth/login', { email: unEnrolled, password: PASSWORD }), {}, env);
    expect(noTotp.status).toBe(403);
    expect((await parsedError(noTotp)).code).toBe('TOTP_ENROLMENT_REQUIRED');
    expect(noTotp.headers.has('set-cookie')).toBe(false);

    const email = `login-${String(++adminCounter)}@test.in`;
    const id = await makeAdmin(email);
    const { secret } = await enrol(app, email);
    const missing = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD }), {}, env);
    expect(missing.status).toBe(401);
    expect((await parsedError(missing)).code).toBe('TOTP_REQUIRED');
    expect(missing.headers.has('set-cookie')).toBe(false);

    const wrongCode = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: await wrongTotp(secret) }), {}, env);
    expect(wrongCode.status).toBe(401);
    expect(wrongCode.headers.has('set-cookie')).toBe(false);
    expect((await parsedError(wrongCode)).code).toBe('INVALID_CREDENTIALS');
    const rightCodeWrongPassword = await app.request(jsonRequest('/auth/login', { email, password: 'incorrect-password', code: await totpCode(secret, Date.now() + 30_000) }), {}, env);
    expect(rightCodeWrongPassword.status).toBe(401);
    expect(rightCodeWrongPassword.headers.has('set-cookie')).toBe(false);
    expect((await parsedError(rightCodeWrongPassword)).code).toBe('INVALID_CREDENTIALS');

    const freshCode = await totpCode(secret, Date.now() + 30_000);
    const success = await app.request(jsonRequest('/auth/login', { email: `  ${email.toUpperCase()}  `, password: PASSWORD, code: freshCode }), {}, env);
    expect(success.status).toBe(200);
    expect(await success.json<{ admin: { id: string; email: string } }>()).toEqual({ admin: { id, email } });
    const cookie = cookieFrom(success);
    expect((await app.request('/v1/admin/auth/me', { headers: { cookie } }, env)).status).toBe(200);
  });

  it('rejects replayed and older authenticator codes', async () => {
    const app = makeApp(url);
    const email = `replay-${String(++adminCounter)}@test.in`;
    await makeAdmin(email);
    const { secret } = await enrol(app, email);
    const old = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: await totpCode(secret, Date.now()) }), {}, env);
    expect(old.status).toBe(401);

    const code = await totpCode(secret, Date.now() + 30_000);
    const success = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code }), {}, env);
    expect(success.status).toBe(200);
    const replay = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code }), {}, env);
    expect(replay.status).toBe(401);
    const older = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: await totpCode(secret, Date.now()) }), {}, env);
    expect(older.status).toBe(401);
  });

  it('allows only one concurrent use of an authenticator code', async () => {
    const app = makeApp(url);
    const email = `concurrent-${String(++adminCounter)}@test.in`;
    await makeAdmin(email);
    const { secret } = await enrol(app, email);
    const code = await totpCode(secret, Date.now() + 30_000);
    const concurrent = await Promise.all([
      app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code }), {}, env),
      app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code }), {}, env),
    ]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([200, 401]);
  });

  it('consumes recovery codes once, accepts normalised spelling, and audits use', async () => {
    const app = makeApp(url);
    const email = `recovery-${String(++adminCounter)}@test.in`;
    const id = await makeAdmin(email);
    const { recoveryCodes } = await enrol(app, email);
    const initialHashCount = (await client.query<{ n: number }>('select cardinality(recovery_code_hashes) as n from admins where id = $1', [id])).rows[0]?.n;
    expect(initialHashCount).toBe(10);

    const first = recoveryCodes[0];
    const second = recoveryCodes[1];
    if (!first || !second) throw new Error('missing recovery code');
    const concurrent = await Promise.all([
      app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: first }), {}, env),
      app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: first }), {}, env),
    ]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([200, 401]);
    expect((await client.query<{ n: number }>('select cardinality(recovery_code_hashes) as n from admins where id = $1', [id])).rows[0]?.n).toBe(9);

    const normalized = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: second.toLowerCase().replace('-', '') }), {}, env);
    expect(normalized.status).toBe(200);
    expect((await client.query<{ action: string }>("select action from admin_audit_logs where admin_id = $1 and action = 'ADMIN_RECOVERY_CODE_USED'", [id])).rows).toHaveLength(2);
    const reused = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: first }), {}, env);
    expect(reused.status).toBe(401);
  });

  it('allows exactly ten email attempts and twenty IP attempts, then sets Retry-After', async () => {
    const email = `throttle-${String(++adminCounter)}@test.in`;
    await makeAdmin(email);
    const { secret } = await enrol(makeApp(url), email);
    const app = makeApp(url);
    const freshCode = await totpCode(secret, Date.now() + 30_000);
    const wrongAttempts: number[] = [];
    for (let i = 0; i < 10; i++) {
      wrongAttempts.push((await app.request(jsonRequest('/auth/login', { email, password: 'bad-password', code: freshCode }, '203.0.113.41'), {}, env)).status);
    }
    const emailBlocked = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: freshCode }, '203.0.113.41'), {}, env);
    expect(wrongAttempts).toEqual(Array(10).fill(401));
    expect(emailBlocked.status).toBe(429);
    expect((await parsedError(emailBlocked)).code).toBe('RATE_LIMITED');
    expect(emailBlocked.headers.get('retry-after')).toBeTruthy();
    vi.setSystemTime(TEST_NOW + 900_001);
    const emailAllowedAfterWindow = await app.request(
      jsonRequest('/auth/login', { email, password: PASSWORD, code: await totpCode(secret, Date.now()) }, '203.0.113.41'), {}, env,
    );
    expect(emailAllowedAfterWindow.status).toBe(200);

    const independentApp = makeApp(url);
    const independentA = await independentApp.request(jsonRequest('/auth/login', { email: 'independent-a@example.com', password: 'bad-password' }, '203.0.113.51'), {}, env);
    const independentB = await independentApp.request(jsonRequest('/auth/login', { email: 'independent-b@example.com', password: 'bad-password' }, '203.0.113.52'), {}, env);
    expect(independentA.status).toBe(401);
    expect(independentB.status).toBe(401);

    const ipApp = makeApp(url);
    const ipStatuses: number[] = [];
    for (let i = 0; i < 20; i++) {
      ipStatuses.push((await ipApp.request(jsonRequest('/auth/login', { email: `different-${String(i)}@example.com`, password: 'bad-password' }, '203.0.113.42'), {}, env)).status);
    }
    const ipBlocked = await ipApp.request(jsonRequest('/auth/login', { email: 'another@example.com', password: 'bad-password' }, '203.0.113.42'), {}, env);
    expect(ipStatuses).toEqual(Array(20).fill(401));
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.headers.get('retry-after')).toBeTruthy();
  }, 30_000);

  it('validates malformed JSON and invalid request shapes', async () => {
    const app = makeApp(url);
    const requests = [
      new Request('http://localhost/v1/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }),
      jsonRequest('/auth/login', { password: PASSWORD }),
      jsonRequest('/auth/login', { email: 'a@b.in', password: '' }),
      jsonRequest('/auth/login', { email: 'a'.repeat(300), password: PASSWORD }),
      jsonRequest('/auth/enrol/confirm', { email: 'a@b.in', password: PASSWORD, code: '12345' }),
    ];
    for (const request of requests) {
      const response = await app.request(request, {}, env);
      expect(response.status).toBe(400);
      expect((await parsedError(response)).code).toBe('VALIDATION_ERROR');
    }
  });

  it('audits enrolled, successful, failed password and failed code events without sensitive values', async () => {
    const app = makeApp(url);
    const email = `audit-${String(++adminCounter)}@test.in`;
    const id = await makeAdmin(email);
    const { secret } = await startEnrol(app, email);
    const wrongPassword = await app.request(jsonRequest('/auth/enrol/start', { email, password: 'wrong-audit-password' }), {}, env);
    expect(wrongPassword.status).toBe(401);
    const badCode = await wrongTotp(secret);
    const wrongCode = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code: badCode }), {}, env);
    expect(wrongCode.status).toBe(401);
    const enrolCode = await totpCode(secret, Date.now());
    const enrolled = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code: enrolCode }), {}, env);
    expect(enrolled.status).toBe(200);
    const loginCode = await totpCode(secret, Date.now() + 30_000);
    const login = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: loginCode }), {}, env);
    expect(login.status).toBe(200);

    const audit = await client.query<{ action: string; admin_id: string; payload_json: unknown }>(
      'select action, admin_id, payload_json from admin_audit_logs where admin_id = $1 order by created_at', [id],
    );
    expect(audit.rows.map((row) => row.action)).toContain('ADMIN_TOTP_ENROLLED');
    expect(audit.rows.map((row) => row.action)).toContain('ADMIN_LOGIN_FAILED');
    expect(audit.rows.map((row) => row.action)).toContain('ADMIN_LOGIN');
    expect(audit.rows.every((row) => row.admin_id === id)).toBe(true);
    const payloadText = JSON.stringify(audit.rows.map((row) => row.payload_json));
    expect(audit.rows.filter((row) => row.action === 'ADMIN_LOGIN_FAILED').map((row) => row.payload_json)).toEqual([
      { reason: 'password' },
      { reason: 'code' },
    ]);
    expect(payloadText).toContain('password');
    expect(payloadText).toContain('code');
    const auditCountBeforeUnknown = audit.rows.length;
    for (const sensitive of [PASSWORD, secret, PEPPER, ENCRYPTION_KEYS, 'wrong-audit-password', badCode, enrolCode, loginCode]) {
      expect(payloadText).not.toContain(sensitive);
    }
    const unknown = await app.request(jsonRequest('/auth/login', { email: 'missing-audit@example.com', password: PASSWORD }), {}, env);
    expect(unknown.status).toBe(401);
    const unknownAudit = await client.query<{ count: string }>('select count(*) from admin_audit_logs where admin_id = $1', [id]);
    expect(Number(unknownAudit.rows[0]?.count)).toBe(auditCountBeforeUnknown);
  });

  it('keeps auth routes open while the launch gate is closed and does not leak secrets', async () => {
    const app = makeApp(url);
    const email = `gate-${String(++adminCounter)}@test.in`;
    await makeAdmin(email);
    const start = await app.request(jsonRequest('/auth/enrol/start', { email, password: PASSWORD }), {}, env);
    expect(start.status).toBe(200);
    const startCopy = start.clone();
    const secret = (await start.json<{ secret: string }>()).secret;
    const startText = await startCopy.text();
    const confirm = await app.request(jsonRequest('/auth/enrol/confirm', { email, password: PASSWORD, code: await totpCode(secret, Date.now()) }), {}, env);
    expect(confirm.status).toBe(200);
    const confirmCopy = confirm.clone();
    const body = await confirm.json<{ recoveryCodes: string[] }>();
    const confirmText = await confirmCopy.text();
    const login = await app.request(jsonRequest('/auth/login', { email, password: PASSWORD, code: await totpCode(secret, Date.now() + 30_000) }), {}, env);
    expect(login.status).toBe(200);
    const loginText = await login.text();
    for (const text of [startText, confirmText, loginText]) {
      expect(text).not.toContain('password_hash');
      expect(text).not.toContain('totp_secret');
      expect(text).not.toContain(PEPPER);
    }
    expect(startText).toContain(secret);
    expect((JSON.parse(confirmText) as { recoveryCodes: string[] }).recoveryCodes).toEqual(body.recoveryCodes);
    expect(loginText).not.toContain(secret);
    for (const code of body.recoveryCodes) {
      expect(startText).not.toContain(code);
      expect(loginText).not.toContain(code);
      expect(confirmText).toContain(code);
    }
    expect((await client.query<{ is_platform_live: boolean }>('select is_platform_live from platform_config')).rows[0]?.is_platform_live).toBe(false);
  });
});
