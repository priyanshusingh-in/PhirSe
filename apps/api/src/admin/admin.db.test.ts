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
import { errorBodySchema } from '@phirse/shared';

const COOKIE_NAME = 'phirse_admin';

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('expected a row');
  return row;
}

let client: pg.Client;
let drop: () => Promise<void>;
let openDb: OpenDb;

beforeAll(async () => {
  ({ client, drop } = await createTestDatabase());
  const db = drizzle(client, { schema });
  openDb = async (fn) => fn(db);
});

afterAll(() => drop());

const adminApp = () => createApp({ openDb: () => openDb });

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
  it('creates an admin with trimmed, lowercased email and null TOTP columns', async () => {
    const db = drizzle(client, { schema });
    const admin = await createAdmin(db, pepper, { email: '  Admin@Example.COM  ', password: 'Correct-horse-battery-1' });
    expect(admin.email).toBe('admin@example.com');

    const row = await client.query<{ email: string; password_hash: string; totp_secret_encrypted: string | null; totp_enabled_at: Date | null; recovery_code_hashes: string[] }>(
      `select email, password_hash, totp_secret_encrypted, totp_enabled_at, recovery_code_hashes from admins where id = $1`,
      [admin.id],
    );
    const r = one(row.rows);
    expect(r.email).toBe('admin@example.com');
    expect(await verifyPassword(db, pepper, 'Correct-horse-battery-1', r.password_hash)).toBe(true);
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

  it('rejects duplicate email even with different case', async () => {
    const db = drizzle(client, { schema });
    await createAdmin(db, pepper, { email: 'unique@test.in', password: 'Correct-horse-battery-1' });
    await expect(createAdmin(db, pepper, { email: 'UNIQUE@TEST.IN', password: 'Correct-horse-battery-1' })).rejects.toThrow(/already exists/);
    const count = await client.query<{ n: string }>(`select count(*) as n from admins where email = 'unique@test.in'`);
    expect(one(count.rows).n).toBe('1');
  });

  it('rejects short and long passwords and bad emails, leaving no row', async () => {
    const db = drizzle(client, { schema });
    const before = await client.query<{ n: string }>(`select count(*) as n from admin_audit_logs`);
    const beforeAudit = one(before.rows).n;
    const attempts: Array<() => Promise<unknown>> = [
      () => createAdmin(db, pepper, { email: 'a@b.in', password: 'short1234' }),
      () => createAdmin(db, pepper, { email: 'a@b.in', password: 'x'.repeat(201) }),
      () => createAdmin(db, pepper, { email: 'no-at-sign', password: 'Correct-horse-battery-1' }),
      () => createAdmin(db, pepper, { email: 'a@b c.in', password: 'Correct-horse-battery-1' }),
      () => createAdmin(db, pepper, { email: '', password: 'Correct-horse-battery-1' }),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toThrow();
    }
    const count = await client.query<{ n: string }>(`select count(*) as n from admins where email = 'a@b.in'`);
    expect(one(count.rows).n).toBe('0');
    const after = await client.query<{ n: string }>(`select count(*) as n from admin_audit_logs`);
    expect(one(after.rows).n).toBe(beforeAudit);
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

  it('token within idle window renews the clock', async () => {
    const db = drizzle(client, { schema });
    const now = new Date('2026-12-13T10:00:00Z');
    const token = await createSession(db, adminId, now);

    let current = now;
    for (let i = 0; i < 12; i++) {
      current = new Date(current.getTime() + 20 * 60 * 1000);
      const found = await findSession(db, token, current);
      expect(found).not.toBeNull();
    }
    const tooLate = new Date(now.getTime() + (SESSION_ABSOLUTE_SECONDS + 1) * 1000);
    expect(await findSession(db, token, tooLate)).toBeNull();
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
    const now = new Date('2026-12-13T10:00:00Z');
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

    const row = await client.query<{ n: string }>(`select count(*) as n from admin_sessions where admin_id = $1`, [adminId]);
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
});
