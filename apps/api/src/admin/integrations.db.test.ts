// Needs Postgres: run with `pnpm test:db`.
import {
  SECRET_NAMES as SHARED_SECRET_NAMES,
  adminOverviewSchema,
  adminPlatformConfigSchema,
  errorBodySchema,
  integrationSecretSchema,
  secretsListResponseSchema,
  sarvamSettingsSchema,
} from '@phirse/shared';
import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { decrypt, parseKeyRing, unpackEncrypted } from '../crypto';
import { pgOpenDb, type OpenDb } from '../db/client';
import { seed } from '../db/seed';
import * as schema from '../db/schema';
import { SECRET_NAMES as DB_SECRET_NAMES } from '../db/schema';
import { createTestDatabase } from '../db/test-db';
import type { Env } from '../env';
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

const PASSWORD = 'Correct-horse-battery-1';
const PEPPER = 'test-password-pepper-not-production';
const KEY1 = randomBytes(32).toString('base64');
const KEY2 = randomBytes(32).toString('base64');
const RING1 = { current: 1, keys: { 1: KEY1 } };
const RING2 = { current: 2, keys: { 1: KEY1, 2: KEY2 } };
const env: Env = {
  PASSWORD_PEPPER: PEPPER,
  ENCRYPTION_KEYS: JSON.stringify(RING1),
  DEV_MOCK_MODE: 'true',
} as Env;
const env2: Env = { ...env, ENCRYPTION_KEYS: JSON.stringify(RING2) };

const app = () => createApp({ openDb: () => openDb, hit: () => Promise.resolve({ allowed: true }) });
/** One fresh connection per request, so two concurrent requests really run on two connections. */
const concurrentApp = () => createApp({ openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) });

const cookie = (): Record<string, string> => ({ cookie: `${COOKIE_NAME}=${sessionToken}` });
const SARVAM_VALUE = 'test-sarvam-key-1234567890abcd';

function jsonRequest(path: string, method: string, body: unknown, headers: Record<string, string> = {}, requestEnv: Env = env) {
  const init: RequestInit = {
    method,
    headers: { 'content-type': 'application/json', ...headers },
  };
  if (method !== 'GET') init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return app().request(path, init, requestEnv);
}

function putSecret(keyName: string, value: string, headers: Record<string, string> = cookie(), requestEnv: Env = env) {
  return jsonRequest('/v1/admin/integrations/secrets', 'PUT', { keyName, value }, headers, requestEnv);
}

function patchSarvam(body: unknown, headers: Record<string, string> = cookie()) {
  return jsonRequest('/v1/admin/integrations/sarvam', 'PATCH', body, headers);
}

interface SecretRow {
  key_name: string;
  value_encrypted_aes256: string;
  encryption_key_version: number;
  masked_hint: string;
  updated_by_admin_id: string | null;
  updated_at: Date;
}

interface AuditRow {
  action: string;
  target_id: string | null;
  payload_json: unknown;
}

async function secretRows(): Promise<SecretRow[]> {
  const res = await client.query<SecretRow>('select * from platform_secrets order by key_name');
  return res.rows;
}

async function secretRow(keyName: string): Promise<SecretRow> {
  return one((await secretRows()).filter((row) => row.key_name === keyName));
}

async function auditRows(action: string): Promise<AuditRow[]> {
  const res = await client.query<AuditRow>(`select action, target_id, payload_json from admin_audit_logs where action = $1 order by created_at`, [action]);
  return res.rows;
}

async function auditCount(): Promise<number> {
  const res = await client.query<{ n: string }>('select count(*) as n from admin_audit_logs');
  return Number(one(res.rows).n);
}

async function auditText(): Promise<string> {
  const res = await client.query('select * from admin_audit_logs order by created_at');
  return JSON.stringify(res.rows);
}

async function sarvamColumns(): Promise<{ sarvam_model_id: string; sarvam_daily_limit_per_tenant: number; sarvam_enabled: boolean; updated_at: Date; updated_by_admin_id: string | null }> {
  const res = await client.query<{ sarvam_model_id: string; sarvam_daily_limit_per_tenant: number; sarvam_enabled: boolean; updated_at: Date; updated_by_admin_id: string | null }>(
    'select sarvam_model_id, sarvam_daily_limit_per_tenant, sarvam_enabled, updated_at, updated_by_admin_id from platform_config',
  );
  return one(res.rows);
}

beforeAll(async () => {
  ({ url, client, drop } = await createTestDatabase());
  const db = drizzle(client, { schema });
  openDb = async (fn) => fn(db);
  await seed(client, 'help@test.in');
  const admin = await createAdmin(db, PEPPER, { email: 'integrations@test.in', password: PASSWORD });
  adminId = admin.id;
  sessionToken = await createSession(db, adminId, new Date());
});

afterAll(() => drop());

describe('auth on the integration routes', () => {
  const routes: [string, string][] = [
    ['GET', '/v1/admin/integrations/secrets'],
    ['PUT', '/v1/admin/integrations/secrets'],
    ['GET', '/v1/admin/integrations/sarvam'],
    ['PATCH', '/v1/admin/integrations/sarvam'],
  ];

  it('returns 401 UNAUTHENTICATED with no cookie, a garbage cookie or an expired session, and changes nothing', async () => {
    const db = drizzle(client, { schema });
    const expiredToken = await createSession(db, adminId, new Date(Date.now() - (SESSION_ABSOLUTE_SECONDS + 60) * 1000));
    const configBefore = await sarvamColumns();
    const secretsBefore = await secretRows();

    for (const [method, path] of routes) {
      for (const headers of [
        {},
        { cookie: `${COOKIE_NAME}=garbage` },
        { cookie: `${COOKIE_NAME}=${expiredToken}` },
      ]) {
        const body = method === 'PUT'
          ? { keyName: 'SARVAM_API_KEY', value: 'auth-test-value-1234567890' }
          : { model: 'sarvam-105b-conversations' };
        const res = await jsonRequest(path, method, body, headers);
        expect(res.status, `${method} ${path} ${JSON.stringify(headers)}`).toBe(401);
        expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
      }
    }

    const configAfter = await sarvamColumns();
    expect(configAfter).toEqual(configBefore);
    expect(await secretRows()).toEqual(secretsBefore);
  });
});

describe('GET /v1/admin/integrations/secrets', () => {
  it('lists the six names in order, all unconfigured on a fresh database', async () => {
    const res = await app().request('/v1/admin/integrations/secrets', { headers: cookie() }, env);
    expect(res.status).toBe(200);
    const body = secretsListResponseSchema.parse(await res.json());
    expect(body.secrets.map((item) => item.keyName)).toEqual([...SHARED_SECRET_NAMES]);
    for (const item of body.secrets) {
      expect(item.configured).toBe(false);
      expect(item.maskedHint).toBeNull();
      expect(item.updatedAt).toBeNull();
    }
  });
});

describe('PUT /v1/admin/integrations/secrets rejections', () => {
  it('rejects invalid bodies with 400 and writes nothing, without echoing the value', async () => {
    const secretsBefore = await secretRows();
    const auditBefore = await auditCount();
    const base = { keyName: 'SARVAM_API_KEY', value: 'valid-secret-value-1234' };
    const badBodies: unknown[] = [
      { ...base, keyName: 'OTHER_KEY' },
      { ...base, value: 'a'.repeat(7) },
      { ...base, value: 'a'.repeat(2049) },
      { ...base, value: 'abcd efghijklmnop' },
      { ...base, value: 'abcd\tefghijklmnop' },
      { keyName: 'SARVAM_API_KEY' },
      { value: base.value },
      { ...base, extra: 1 },
      {},
      'not json',
    ];

    for (const body of badBodies) {
      const res = await jsonRequest('/v1/admin/integrations/secrets', 'PUT', body, cookie());
      expect(res.status, JSON.stringify(body)).toBe(400);
      const text = await res.text();
      expect(errorBodySchema.parse(JSON.parse(text)).code).toBe('VALIDATION_ERROR');
      expect(text).not.toContain('valid-secret');
    }

    const empty = await app().request('/v1/admin/integrations/secrets', { method: 'PUT', headers: cookie() }, env);
    expect(empty.status).toBe(400);
    expect(errorBodySchema.parse(await empty.json()).code).toBe('VALIDATION_ERROR');

    expect(await secretRows()).toEqual(secretsBefore);
    expect(await auditCount()).toBe(auditBefore);
  });
});

describe('Sarvam settings read', () => {
  it('returns the seeded defaults', async () => {
    const res = await app().request('/v1/admin/integrations/sarvam', { headers: cookie() }, env);
    expect(res.status).toBe(200);
    expect(sarvamSettingsSchema.parse(await res.json())).toEqual({
      model: 'sarvam-105b',
      dailyLimitPerTenant: 20,
      enabled: false,
    });
  });

  it('is 404 NOT_FOUND when the config row is missing', async () => {
    await client.query('delete from platform_config');
    try {
      const res = await app().request('/v1/admin/integrations/sarvam', { headers: cookie() }, env);
      expect(res.status).toBe(404);
      expect(errorBodySchema.parse(await res.json()).code).toBe('NOT_FOUND');
    } finally {
      await seed(client, 'help@test.in');
    }
  });
});

describe('Sarvam activation guard', () => {
  it('refuses to turn Sarvam on without SARVAM_API_KEY and writes nothing', async () => {
    const before = await sarvamColumns();
    const auditBefore = await auditCount();

    const res = await patchSarvam({ enabled: true });
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('SECRET_NOT_CONFIGURED');
    expect(await sarvamColumns()).toEqual(before);
    expect(await auditCount()).toBe(auditBefore);
  });

  it('refuses a combined enable-plus-limit patch as a whole', async () => {
    const before = await sarvamColumns();
    const res = await patchSarvam({ enabled: true, dailyLimitPerTenant: 99 });
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('SECRET_NOT_CONFIGURED');
    expect(await sarvamColumns()).toEqual(before);
  });

  it('still refuses when another secret is saved but not the Sarvam key', async () => {
    const put = await putSecret('RAZORPAY_KEY_ID', 'rzp-key-id-1234567890');
    expect(put.status).toBe(200);
    const res = await patchSarvam({ enabled: true });
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('SECRET_NOT_CONFIGURED');
  });
});

describe('PUT /v1/admin/integrations/secrets', () => {
  it('stores the secret encrypted, returns only a hint and never leaks the value', async () => {
    const res = await putSecret('SARVAM_API_KEY', SARVAM_VALUE);
    expect(res.status).toBe(200);
    const text = await res.text();
    const item = integrationSecretSchema.parse(JSON.parse(text));
    expect(item.keyName).toBe('SARVAM_API_KEY');
    expect(item.configured).toBe(true);
    expect(item.maskedHint).toBe('••••abcd');
    expect(typeof item.updatedAt).toBe('string');
    expect(text).not.toContain(SARVAM_VALUE);
    expect(text).not.toContain(SARVAM_VALUE.slice(0, 12));

    const listText = await (await app().request('/v1/admin/integrations/secrets', { headers: cookie() }, env)).text();
    expect(listText).not.toContain(SARVAM_VALUE);
    expect(listText).not.toContain(SARVAM_VALUE.slice(0, 12));
    const list = secretsListResponseSchema.parse(JSON.parse(listText));
    expect(list.secrets.find((secret) => secret.keyName === 'SARVAM_API_KEY')?.configured).toBe(true);

    const row = await secretRow('SARVAM_API_KEY');
    expect(row.value_encrypted_aes256).toMatch(/^\d+\.[^.]+\.[^.]+$/);
    expect(row.value_encrypted_aes256).not.toContain(SARVAM_VALUE);
    expect(row.encryption_key_version).toBe(RING1.current);
    expect(row.masked_hint).toBe('••••abcd');
    expect(row.updated_by_admin_id).toBe(adminId);
    expect(await decrypt(RING1, unpackEncrypted(row.value_encrypted_aes256))).toBe(SARVAM_VALUE);
  });

  it('audits the name only, never the value or the hint', async () => {
    const rows = (await auditRows('INTEGRATION_SECRET_SET')).filter((row) => row.target_id === 'SARVAM_API_KEY');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload_json).toEqual({});
    const text = await auditText();
    expect(text).not.toContain(SARVAM_VALUE);
    // The audit rows' ids are random hex, so a hint like 'abcd' can occur in them by chance: check the payloads only.
    expect(JSON.stringify(rows.map((row) => row.payload_json))).not.toContain('abcd');
  });

  it('replaces in place, changes the ciphertext even for the same value, and audits each write', async () => {
    const first = await secretRow('SARVAM_API_KEY');
    const auditBefore = (await auditRows('INTEGRATION_SECRET_SET')).length;

    const replacedValue = 'replacement-sarvam-key-9876wxyz';
    const replaced = await putSecret('SARVAM_API_KEY', replacedValue);
    expect(replaced.status).toBe(200);
    expect(integrationSecretSchema.parse(await replaced.json()).maskedHint).toBe('••••wxyz');

    const rows = await secretRows();
    expect(rows.filter((row) => row.key_name === 'SARVAM_API_KEY')).toHaveLength(1);
    const afterReplace = await secretRow('SARVAM_API_KEY');
    expect(afterReplace.value_encrypted_aes256).not.toBe(first.value_encrypted_aes256);
    expect(await decrypt(RING1, unpackEncrypted(afterReplace.value_encrypted_aes256))).toBe(replacedValue);

    const again = await putSecret('SARVAM_API_KEY', replacedValue);
    expect(again.status).toBe(200);
    const afterSame = await secretRow('SARVAM_API_KEY');
    expect(afterSame.value_encrypted_aes256).not.toBe(afterReplace.value_encrypted_aes256);
    expect(await decrypt(RING1, unpackEncrypted(afterSame.value_encrypted_aes256))).toBe(replacedValue);

    expect((await auditRows('INTEGRATION_SECRET_SET')).length).toBe(auditBefore + 2);
  });

  it('can save every name', async () => {
    for (const keyName of SHARED_SECRET_NAMES) {
      if (keyName === 'SARVAM_API_KEY') continue;
      const res = await putSecret(keyName, `value-for-${keyName}-1234567890`);
      expect(res.status, keyName).toBe(200);
    }
    const list = secretsListResponseSchema.parse(
      await (await app().request('/v1/admin/integrations/secrets', { headers: cookie() }, env)).json(),
    );
    expect(list.secrets.every((secret) => secret.configured)).toBe(true);
    expect(list.secrets.map((secret) => secret.keyName)).toEqual([...SHARED_SECRET_NAMES]);
  });

  it('trims surrounding whitespace and hides short values completely', async () => {
    const padded = '  padded-secret-value-xyz  \n';
    const res = await putSecret('RAZORPAY_KEY_SECRET', padded);
    expect(res.status).toBe(200);
    const row = await secretRow('RAZORPAY_KEY_SECRET');
    expect(await decrypt(RING1, unpackEncrypted(row.value_encrypted_aes256))).toBe('padded-secret-value-xyz');
    expect(row.masked_hint).toBe('••••-xyz');

    const short = 'abcdefghijklmno';
    const shortRes = await putSecret('RAZORPAY_KEY_SECRET', short);
    expect(shortRes.status).toBe(200);
    const shortItem = integrationSecretSchema.parse(await shortRes.json());
    expect(shortItem.maskedHint).toBe('••••••••');
    for (const character of short) expect(shortItem.maskedHint).not.toContain(character);
  });
});

describe('key rotation', () => {
  it('keeps old versions readable and writes new secrets under the current version', async () => {
    const old = await secretRow('SARVAM_API_KEY');
    expect(old.encryption_key_version).toBe(1);

    const res = await putSecret('RAZORPAY_KEY_SECRET', 'rotated-key-secret-1234567890', cookie(), env2);
    expect(res.status).toBe(200);
    const newRow = await secretRow('RAZORPAY_KEY_SECRET');
    expect(newRow.encryption_key_version).toBe(2);
    const ring2 = parseKeyRing(env2.ENCRYPTION_KEYS);
    expect(await decrypt(ring2, unpackEncrypted(newRow.value_encrypted_aes256))).toBe('rotated-key-secret-1234567890');

    const oldAfter = await secretRow('SARVAM_API_KEY');
    expect(oldAfter.encryption_key_version).toBe(1);
    expect(await decrypt(ring2, unpackEncrypted(oldAfter.value_encrypted_aes256))).toBe(
      await decrypt(RING1, unpackEncrypted(oldAfter.value_encrypted_aes256)),
    );

    const replaced = await putSecret('SARVAM_API_KEY', 'rotated-sarvam-key-abcdefgh', cookie(), env2);
    expect(replaced.status).toBe(200);
    expect((await secretRow('SARVAM_API_KEY')).encryption_key_version).toBe(2);
  });
});

describe('broken key ring', () => {
  it('returns a generic 500 without the value and writes nothing', async () => {
    const brokenEnv: Env = { ...env, ENCRYPTION_KEYS: 'not json' };
    const secretsBefore = await secretRows();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const value = 'never-logged-value-1234567890';
      const res = await putSecret('RAZORPAY_KEY_ID', value, cookie(), brokenEnv);
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(errorBodySchema.parse(JSON.parse(text)).code).toBe('INTERNAL_ERROR');
      expect(text).not.toContain(value);
      expect(text).not.toContain('ENCRYPTION_KEYS');
      expect(await secretRows()).toEqual(secretsBefore);
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(value);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('concurrency', () => {
  it('keeps exactly one row for two simultaneous writes of the same name', async () => {
    const first = 'concurrent-secret-aaaa1111';
    const second = 'concurrent-secret-bbbb2222';
    const put = (value: string) =>
      concurrentApp().request(
        '/v1/admin/integrations/secrets',
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', ...cookie() },
          body: JSON.stringify({ keyName: 'RAZORPAY_WEBHOOK_SECRET', value }),
        },
        env2,
      );

    const [a, b] = await Promise.all([put(first), put(second)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    const rows = (await secretRows()).filter((row) => row.key_name === 'RAZORPAY_WEBHOOK_SECRET');
    expect(rows).toHaveLength(1);
    const ring2 = parseKeyRing(env2.ENCRYPTION_KEYS);
    const stored = await decrypt(ring2, unpackEncrypted(rows[0]?.value_encrypted_aes256 ?? ''));
    expect([first, second]).toContain(stored);
  });
});

describe('overview', () => {
  it('lists the configured secret names only', async () => {
    const res = await app().request('/v1/admin/overview', { headers: cookie() }, env);
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = adminOverviewSchema.parse(JSON.parse(text));
    expect(body.readiness.secretsConfigured).toEqual([...SHARED_SECRET_NAMES].sort());
    expect(text).not.toContain('••••');
    for (const value of [SARVAM_VALUE, 'padded-secret-value-xyz']) {
      expect(text).not.toContain(value);
    }
  });
});

describe('Sarvam settings write', () => {
  it('changes the model only, audits the changed field and sets the admin', async () => {
    const before = await sarvamColumns();
    const res = await patchSarvam({ model: 'sarvam-105b-conversations' });
    expect(res.status).toBe(200);
    expect(sarvamSettingsSchema.parse(await res.json())).toEqual({
      model: 'sarvam-105b-conversations',
      dailyLimitPerTenant: 20,
      enabled: false,
    });
    const rows = await auditRows('SARVAM_SETTINGS_UPDATED');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.target_id).toBe('platform_config');
    expect(rows[0]?.payload_json).toEqual({
      changes: { model: { from: before.sarvam_model_id, to: 'sarvam-105b-conversations' } },
    });
    const after = await sarvamColumns();
    expect(after.updated_by_admin_id).toBe(adminId);
    // Not an ordering check: the old value is the database's clock, the new one the app's, and the two can differ.
    expect(after.updated_at.getTime()).not.toBe(before.updated_at.getTime());
  });

  it('changes the daily limit only', async () => {
    const auditBefore = (await auditRows('SARVAM_SETTINGS_UPDATED')).length;
    const res = await patchSarvam({ dailyLimitPerTenant: 50 });
    expect(res.status).toBe(200);
    expect(sarvamSettingsSchema.parse(await res.json()).dailyLimitPerTenant).toBe(50);
    const rows = await auditRows('SARVAM_SETTINGS_UPDATED');
    expect(rows.length).toBe(auditBefore + 1);
    expect(rows[rows.length - 1]?.payload_json).toEqual({
      changes: { dailyLimitPerTenant: { from: 20, to: 50 } },
    });
  });

  it('writes nothing when the values do not change', async () => {
    const before = await sarvamColumns();
    const auditBefore = (await auditRows('SARVAM_SETTINGS_UPDATED')).length;
    const res = await patchSarvam({ model: 'sarvam-105b-conversations', dailyLimitPerTenant: 50, enabled: false });
    expect(res.status).toBe(200);
    expect((await sarvamColumns()).updated_at.getTime()).toBe(before.updated_at.getTime());
    expect((await auditRows('SARVAM_SETTINGS_UPDATED')).length).toBe(auditBefore);
  });

  it('rejects invalid bodies with 400 and changes nothing', async () => {
    const before = await sarvamColumns();
    const auditBefore = await auditCount();
    const badBodies: unknown[] = [
      { model: 'other' },
      { dailyLimitPerTenant: 0 },
      { dailyLimitPerTenant: 1001 },
      { dailyLimitPerTenant: 1.5 },
      { dailyLimitPerTenant: '20' },
      { enabled: 'yes' },
      {},
      { enabled: true, extra: 1 },
      'not json',
    ];
    for (const body of badBodies) {
      const res = await patchSarvam(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    }
    expect(await sarvamColumns()).toEqual(before);
    expect(await auditCount()).toBe(auditBefore);
  });

  it('can be enabled now that the Sarvam key is saved, and disabled without one', async () => {
    const on = await patchSarvam({ enabled: true });
    expect(on.status).toBe(200);
    expect(sarvamSettingsSchema.parse(await on.json()).enabled).toBe(true);
    const rows = await auditRows('SARVAM_SETTINGS_UPDATED');
    expect(rows[rows.length - 1]?.payload_json).toEqual({ changes: { enabled: { from: false, to: true } } });

    await client.query(`delete from platform_secrets where key_name = 'SARVAM_API_KEY'`);
    const off = await patchSarvam({ enabled: false });
    expect(off.status).toBe(200);
    expect(sarvamSettingsSchema.parse(await off.json()).enabled).toBe(false);
  });
});

describe('independence and drift guards', () => {
  it('keeps the Sarvam fields out of the platform config route', async () => {
    const text = await (await app().request('/v1/admin/platform/config', { headers: cookie() }, env)).text();
    expect(adminPlatformConfigSchema.safeParse(JSON.parse(text)).success).toBe(true);
    expect(text.toLowerCase()).not.toContain('sarvam');
    expect(text).not.toContain('••••');
  });

  it('shares the same six secret names as the database schema', () => {
    expect(SHARED_SECRET_NAMES).toEqual(DB_SECRET_NAMES);
  });

  it('accepts every secret name in the database check constraint and refuses another', async () => {
    for (const keyName of DB_SECRET_NAMES) {
      await client.query(
        `insert into platform_secrets (key_name, value_encrypted_aes256, encryption_key_version, masked_hint)
         values ($1, '1.x.y', 1, '••••••••') on conflict (key_name) do nothing`,
        [keyName],
      );
    }
    await expect(
      client.query(
        `insert into platform_secrets (key_name, value_encrypted_aes256, encryption_key_version, masked_hint)
         values ('OTHER_KEY', '1.x.y', 1, '••••••••')`,
      ),
    ).rejects.toThrow();
  });
});
