// Needs Postgres: run with `pnpm test:db`.
import pg from 'pg';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../db/test-db';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema';
import type { OpenDb } from '../db/client';
import { hashPassword, verifyPassword } from './passwords.ts';
import { createAdmin } from './create-admin.ts';
import { createSession, findSession, deleteSession, SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS } from './sessions.ts';
import { sha256Hex } from '../crypto.ts';
import { createApp } from '../app.ts';
import { startSession, COOKIE_NAME } from './auth.ts';
import { seed } from '../db/seed';
import { errorBodySchema } from '@phirse/shared';

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('expected a row');
  return row;
}

let url: string;
let client: pg.Client;
let drop: () => Promise<void>;
let openDb: OpenDb;

beforeAll(async () => {
  ({ url, client, drop } = await createTestDatabase());
  const db = drizzle(client, { schema });
  openDb = async (fn) => fn(db);
});

afterAll(() => drop());

const adminApp = () => createApp({ openDb: () => openDb, hit: () => Promise.resolve({ allowed: true }) });

async function countRows(table: 'admins' | 'admin_audit_logs'): Promise<number> {
  const res = await client.query<{ n: string }>(`select count(*) as n from ${table}`);
  return Number(one(res.rows).n);
}

const pepper = 'test-pepper-do-not-use-in-production';

describe('passwords', () => {
  it('hashes to a bcrypt hash of cost 10', async () => {
    const db = drizzle(client, { schema });
    const hash = await hashPassword(db, pepper, 'Correct-horse-battery-1');
    expect(hash.startsWith('$2a$10$')).toBe(true);
    expect(hash.length).toBe(60);
  });

  it('salts differently each time', async () => {
    const db = drizzle(client, { schema });
    const h1 = await hashPassword(db, pepper, 'same-password');
    const h2 = await hashPassword(db, pepper, 'same-password');
    expect(h1).not.toBe(h2);
    expect(await verifyPassword(db, pepper, 'same-password', h1)).toBe(true);
    expect(await verifyPassword(db, pepper, 'same-password', h2)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const db = drizzle(client, { schema });
    const hash = await hashPassword(db, pepper, 'right-password');
    expect(await verifyPassword(db, pepper, 'wrong-password', hash)).toBe(false);
  });

  it('rejects the right password under a different pepper', async () => {
    const db = drizzle(client, { schema });
    const hash = await hashPassword(db, pepper, 'right-password');
    expect(await verifyPassword(db, 'different-pepper', 'right-password', hash)).toBe(false);
  });

  it('handles a 500-character password', async () => {
    const db = drizzle(client, { schema });
    const pw500 = 'x'.repeat(500);
    const hash = await hashPassword(db, pepper, pw500);
    expect(await verifyPassword(db, pepper, pw500, hash)).toBe(true);
    expect(await verifyPassword(db, pepper, 'x'.repeat(499) + 'y', hash)).toBe(false);
  });

  it('stored hash is never the password or its pre-hash', async () => {
    const db = drizzle(client, { schema });
    const hash = await hashPassword(db, pepper, 'Correct-horse-battery-1');
    expect(hash).not.toBe('Correct-horse-battery-1');
    const { passwordPrehash } = await import('../crypto.ts');
    const prehash = await passwordPrehash(pepper, 'Correct-horse-battery-1');
    expect(hash).not.toBe(prehash);
  });
});

describe('createAdmin', () => {
  const goodPassword = 'Correct-horse-battery-1';

  it('creates an admin with trimmed, lowercased email and null TOTP columns', async () => {
    const db = drizzle(client, { schema });
    const admin = await createAdmin(db, pepper, { email: '  Admin@Example.COM  ', password: goodPassword });
    expect(admin.email).toBe('admin@example.com');

    const row = await client.query<{ email: string; password_hash: string; totp_secret_encrypted: string | null; totp_enabled_at: Date | null; recovery_code_hashes: string[] }>(
      `select email, password_hash, totp_secret_encrypted, totp_enabled_at, recovery_code_hashes from admins where id = $1`,
      [admin.id],
    );
    const r = one(row.rows);
    expect(r.email).toBe('admin@example.com');
    expect(await verifyPassword(db, pepper, goodPassword, r.password_hash)).toBe(true);
    expect(r.totp_secret_encrypted).toBeNull();
    expect(r.totp_enabled_at).toBeNull();
    expect(r.recovery_code_hashes).toEqual([]);

    const audit = await client.query<{ action: string; target_id: string }>(
      `select action, target_id from admin_audit_logs where admin_id = $1`,
      [admin.id],
    );
    expect(one(audit.rows).action).toBe('ADMIN_CREATED');
    expect(one(audit.rows).target_id).toBe(admin.id);
  });

  const invalidInputs = [
    { name: 'a password of 11 characters', email: 'short@test.in', password: 'a'.repeat(11), message: /password must be between 12 and 200/ },
    { name: 'a password of 201 characters', email: 'long@test.in', password: 'a'.repeat(201), message: /password must be between 12 and 200/ },
    { name: 'an email without @', email: 'no-at-sign', password: goodPassword, message: /email must be something@something.something/ },
    { name: 'an email with a space', email: 'a@b c.in', password: goodPassword, message: /email must be something@something.something/ },
    { name: 'an empty email', email: '', password: goodPassword, message: /email must be something@something.something/ },
  ];

  for (const input of invalidInputs) {
    it(`rejects ${input.name} and leaves no admin or audit row`, async () => {
      const db = drizzle(client, { schema });
      const adminsBefore = await countRows('admins');
      const auditBefore = await countRows('admin_audit_logs');
      await expect(createAdmin(db, pepper, { email: input.email, password: input.password })).rejects.toThrow(input.message);
      expect(await countRows('admins')).toBe(adminsBefore);
      expect(await countRows('admin_audit_logs')).toBe(auditBefore);
    });
  }

  it('rejects a duplicate email in a different letter case and leaves no extra admin or audit row', async () => {
    const db = drizzle(client, { schema });
    await createAdmin(db, pepper, { email: 'unique@test.in', password: goodPassword });
    const auditBefore = await countRows('admin_audit_logs');
    await expect(createAdmin(db, pepper, { email: 'UNIQUE@TEST.IN', password: goodPassword })).rejects.toThrow(/already exists/);
    const count = await client.query<{ n: string }>(`select count(*) as n from admins where email = 'unique@test.in'`);
    expect(one(count.rows).n).toBe('1');
    expect(await countRows('admin_audit_logs')).toBe(auditBefore);
  });

  it('creates exactly one admin when two creates race for the same email', async () => {
    const other = new pg.Client({ connectionString: url });
    await other.connect();
    try {
      const dbA = drizzle(client, { schema });
      const dbB = drizzle(other, { schema });
      const email = 'race@test.in';
      const results = await Promise.allSettled([
        createAdmin(dbA, pepper, { email, password: goodPassword }),
        createAdmin(dbB, pepper, { email: email.toUpperCase(), password: goodPassword }),
      ]);

      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const reason = (rejected[0] as PromiseRejectedResult).reason as unknown;
      expect(reason).toBeInstanceOf(Error);
      const message = (reason as Error).message;
      expect(message).toBe(`an admin with the email ${email} already exists`);
      expect(message).not.toMatch(/duplicate key|23505|admins_email/i);

      const count = await client.query<{ n: string }>(`select count(*) as n from admins where email = $1`, [email]);
      expect(one(count.rows).n).toBe('1');
    } finally {
      await other.end();
    }
  });

  it('rolls back the admin row when the audit insert fails', async () => {
    const { client: brokenClient, drop: dropBroken } = await createTestDatabase();
    try {
      await brokenClient.query('drop table admin_audit_logs');
      const brokenDb = drizzle(brokenClient, { schema });
      await expect(
        createAdmin(brokenDb, pepper, { email: 'rollback@test.in', password: goodPassword }),
      ).rejects.toThrow();
      const count = await brokenClient.query<{ n: string }>(`select count(*) as n from admins`);
      expect(one(count.rows).n).toBe('0');
    } finally {
      await dropBroken();
    }
  });
});

describe('sessions', () => {
  let adminId: string;

  beforeAll(async () => {
    const db = drizzle(client, { schema });
    const admin = await createAdmin(db, pepper, { email: 'session-admin@test.in', password: 'Correct-horse-battery-1' });
    adminId = admin.id;
  });

  it('createSession returns a token and stores only its hash', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token = await createSession(db, adminId, now);
    expect(token.length).toBeGreaterThan(0);

    const row = await client.query<{ token_hash: string }>(
      `select token_hash from admin_sessions where admin_id = $1`,
      [adminId],
    );
    const hash = one(row.rows).token_hash;
    expect(hash).toBe(await sha256Hex(token));
    expect(hash).not.toBe(token);
  });

  it('findSession returns the admin and renews last_seen_at', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token = await createSession(db, adminId, now);

    const hash = await sha256Hex(token);
    const check = await client.query<{ token_hash: string }>(
      `select token_hash from admin_sessions where token_hash = $1`,
      [hash],
    );
    expect(check.rows.length).toBe(1);

    const first = await findSession(db, token, now);
    expect(first).not.toBeNull();
    if (!first) throw new Error('unreachable');
    expect(first.admin.id).toBe(adminId);
    expect(first.admin.email).toBe('session-admin@test.in');

    const later = new Date(now.getTime() + 10 * 60 * 1000);
    const second = await findSession(db, token, later);
    expect(second).not.toBeNull();

    const row = await client.query<{ last_seen_at: Date }>(
      `select last_seen_at from admin_sessions where admin_id = $1`,
      [adminId],
    );
    const sessionsForAdmin = row.rows;
    const found = sessionsForAdmin.find((r) => r.last_seen_at.getTime() === later.getTime());
    expect(found).toBeDefined();
  });

  it('unknown token returns null', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    expect(await findSession(db, 'unknown-token', now)).toBeNull();
  });

  it('token past absolute expiry returns null and deletes the row', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token = await createSession(db, adminId, now);
    const hash = await sha256Hex(token);
    const expired = new Date(now.getTime() + (SESSION_ABSOLUTE_SECONDS + 1) * 1000);
    expect(await findSession(db, token, expired)).toBeNull();
    const row = await client.query<{ n: string }>(
      `select count(*) as n from admin_sessions where token_hash = $1`,
      [hash],
    );
    expect(one(row.rows).n).toBe('0');
  });

  it('token past idle expiry returns null and deletes the row', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token = await createSession(db, adminId, now);
    const hash = await sha256Hex(token);
    const idle = new Date(now.getTime() + (SESSION_IDLE_SECONDS + 1) * 1000);
    expect(await findSession(db, token, idle)).toBeNull();
    const row = await client.query<{ n: string }>(
      `select count(*) as n from admin_sessions where token_hash = $1`,
      [hash],
    );
    expect(one(row.rows).n).toBe('0');
  });

  it('keeps a session alive every 20 minutes until the 8-hour absolute expiry', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token = await createSession(db, adminId, now);

    for (let minutes = 20; minutes < SESSION_ABSOLUTE_SECONDS / 60; minutes += 20) {
      const current = new Date(now.getTime() + minutes * 60 * 1000);
      const found = await findSession(db, token, current);
      expect(found, `alive at minute ${String(minutes)}`).not.toBeNull();
    }

    const justBeforeExpiry = new Date(now.getTime() + (SESSION_ABSOLUTE_SECONDS - 60) * 1000);
    expect(await findSession(db, token, justBeforeExpiry)).not.toBeNull();

    const afterExpiry = new Date(now.getTime() + (SESSION_ABSOLUTE_SECONDS + 1) * 1000);
    expect(await findSession(db, token, afterExpiry)).toBeNull();
  });

  it('two sessions for one admin are independent', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token1 = await createSession(db, adminId, now);
    const token2 = await createSession(db, adminId, now);
    expect(token1).not.toBe(token2);

    await deleteSession(db, token1);
    const stillValid = await findSession(db, token2, now);
    expect(stillValid).not.toBeNull();
    if (!stillValid) throw new Error('unreachable');
    expect(stillValid.admin.id).toBe(adminId);
  });

  it('createSession removes other expired rows', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    await client.query(`delete from admin_sessions where admin_id = $1`, [adminId]);
    await createSession(db, adminId, new Date(now.getTime() - (SESSION_ABSOLUTE_SECONDS + 1) * 1000));
    await createSession(db, adminId, now);
    const row = await client.query<{ n: string }>(`select count(*) as n from admin_sessions where admin_id = $1`, [adminId]);
    expect(one(row.rows).n).toBe('1');
  });
});

describe('admin routes', () => {
  let adminId: string;
  let sessionToken: string;

  beforeAll(async () => {
    const db = drizzle(client, { schema });
    const admin = await createAdmin(db, pepper, { email: 'route-admin@test.in', password: 'Correct-horse-battery-1' });
    adminId = admin.id;
    // Relative to the machine clock: a fixed date becomes an expired session once that day passes.
    const now = new Date();
    sessionToken = await createSession(db, adminId, now);
  });

  it('GET /v1/admin/auth/me without a cookie is 401', async () => {
    const res = await adminApp().request('/v1/admin/auth/me');
    expect(res.status).toBe(401);
    const body = errorBodySchema.parse(await res.json());
    expect(body.code).toBe('UNAUTHENTICATED');
  });

  it('GET /v1/admin/auth/me with a garbage cookie is 401', async () => {
    const res = await adminApp().request('/v1/admin/auth/me', {
      headers: { cookie: `${COOKIE_NAME}=garbage` },
    });
    expect(res.status).toBe(401);
    expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
  });

  it('GET /v1/admin/auth/me with an expired session is 401', async () => {
    const db = drizzle(client, { schema });
    const expiredAt = new Date(Date.now() - (SESSION_ABSOLUTE_SECONDS + 60) * 1000);
    const token = await createSession(db, adminId, expiredAt);
    const res = await adminApp().request('/v1/admin/auth/me', {
      headers: { cookie: `${COOKIE_NAME}=${token}` },
    });
    expect(res.status).toBe(401);
    expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
  });

  it('GET /v1/admin/auth/me with an idle session is 401', async () => {
    const db = drizzle(client, { schema });
    const idleSince = new Date(Date.now() - (SESSION_IDLE_SECONDS + 60) * 1000);
    const token = await createSession(db, adminId, idleSince);
    const res = await adminApp().request('/v1/admin/auth/me', {
      headers: { cookie: `${COOKIE_NAME}=${token}` },
    });
    expect(res.status).toBe(401);
    expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
  });

  it('GET /v1/admin/auth/me with a valid session is 200 with only admin fields', async () => {
    const res = await adminApp().request('/v1/admin/auth/me', {
      headers: { cookie: `${COOKIE_NAME}=${sessionToken}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ admin: { id: adminId, email: 'route-admin@test.in' } });
    const text = JSON.stringify(body);
    expect(text).not.toContain('password_hash');
    expect(text).not.toContain(sessionToken);
  });

  it('sets the session cookie flags for an HTTPS origin and without Secure in mock mode', async () => {
    const app = createApp({ openDb: () => openDb, hit: () => Promise.resolve({ allowed: true }) });
    app.get('/v1/admin/test/session', async (c) => {
      await openDb(async (db) => {
        await startSession(c, db, adminId);
      });
      return c.json({ ok: true });
    });

    const secure = await app.request('/v1/admin/test/session', {}, {});
    expect(secure.status).toBe(200);
    const secureCookie = secure.headers.get('set-cookie') ?? '';
    expect(secureCookie).toContain(`${COOKIE_NAME}=`);
    expect(secureCookie).toContain('HttpOnly');
    expect(secureCookie).toContain('SameSite=Strict');
    expect(secureCookie).toContain('Path=/v1/admin');
    expect(secureCookie).toContain('Max-Age=28800');
    expect(secureCookie).toContain('Secure');

    const mock = await app.request('/v1/admin/test/session', {}, { DEV_MOCK_MODE: 'true' });
    expect(mock.status).toBe(200);
    const mockCookie = mock.headers.get('set-cookie') ?? '';
    expect(mockCookie).toContain('HttpOnly');
    expect(mockCookie).toContain('SameSite=Strict');
    expect(mockCookie).toContain('Path=/v1/admin');
    expect(mockCookie).toContain('Max-Age=28800');
    expect(mockCookie).not.toContain('Secure');
  });

  it('POST /v1/admin/auth/logout with a valid cookie clears the session', async () => {
    const res = await adminApp().request('/v1/admin/auth/logout', {
      method: 'POST',
      headers: { cookie: `${COOKIE_NAME}=${sessionToken}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/v1/admin');
    expect(setCookie).toContain('Max-Age=0');
    expect(setCookie).toContain(`${COOKIE_NAME}=`);

    const me = await adminApp().request('/v1/admin/auth/me', {
      headers: { cookie: `${COOKIE_NAME}=${sessionToken}` },
    });
    expect(me.status).toBe(401);

    const row = await client.query<{ n: string }>(`select count(*) as n from admin_sessions where token_hash = $1`, [
      await sha256Hex(sessionToken),
    ]);
    expect(one(row.rows).n).toBe('0');

    const audit = await client.query<{ action: string }>(
      `select action from admin_audit_logs where admin_id = $1 and action = 'ADMIN_LOGOUT'`,
      [adminId],
    );
    expect(audit.rows.length).toBe(1);
  });

  it('POST /v1/admin/auth/logout without a cookie is 401', async () => {
    const res = await adminApp().request('/v1/admin/auth/logout', { method: 'POST' });
    expect(res.status).toBe(401);
    expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
  });

  it('GET /v1/admin/anything is still 404', async () => {
    const res = await adminApp().request('/v1/admin/anything');
    expect(res.status).toBe(404);
  });

  describe('with the platform seeded and closed', () => {
    beforeAll(() => seed(client, 'help@test.in'));

    it('keeps the admin route open and the gate closed', async () => {
      const db = drizzle(client, { schema });
      const token = await createSession(db, adminId, new Date());
      const res = await adminApp().request('/v1/admin/auth/me', {
        headers: { cookie: `${COOKIE_NAME}=${token}` },
      });
      expect(res.status).toBe(200);
      expect((await adminApp().request('/v1/admin/anything')).status).toBe(404);

      const status = await adminApp().request('/v1/platform/status');
      expect(await status.json()).toMatchObject({ isLive: false });
    });
  });
});
