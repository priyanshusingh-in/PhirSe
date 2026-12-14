// Needs Postgres: run with `pnpm test:db`.
import {
  gameSchema,
  gamesListResponseSchema,
  errorBodySchema,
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

async function auditRows(action: string): Promise<{ action: string; target_id: string | null; payload_json: unknown }[]> {
  const res = await client.query(`select action, target_id, payload_json from admin_audit_logs where action = $1 order by created_at`, [action]);
  return res.rows as { action: string; target_id: string | null; payload_json: unknown }[];
}

type GameDbRow = { id: string; is_active: boolean; version: number; default_config_json: Record<string, unknown>; name: string; description: string };

async function gameRow(id: string): Promise<GameDbRow> {
  const res = await client.query<GameDbRow>('select id, is_active, version, default_config_json, name, description from games where id = $1', [id]);
  return one(res.rows);
}

async function gamesCount(): Promise<number> {
  const res = await client.query<{ n: string }>('select count(*) as n from games');
  return Number(one(res.rows).n);
}

async function patchJson(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app().request(path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function postJson(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app().request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeAll(async () => {
  ({ url, client, drop } = await createTestDatabase());
  const db = drizzle(client, { schema });
  openDb = async (fn) => fn(db);
  await seed(client, 'help@test.in');
  const admin = await createAdmin(db, pepper, { email: 'games-admin@test.in', password: PASSWORD });
  adminId = admin.id;
  sessionToken = await createSession(db, adminId, new Date());
});

afterAll(() => drop());

describe('auth on the game routes', () => {
  const routes: [string, string][] = [
    ['GET', '/v1/admin/games'],
    ['POST', '/v1/admin/games'],
    ['PATCH', '/v1/admin/games/chai-catch'],
  ];

  it('returns 401 UNAUTHENTICATED with no cookie, a garbage cookie or an expired session, and changes nothing', async () => {
    const db = drizzle(client, { schema });
    const expiredToken = await createSession(db, adminId, new Date(Date.now() - (SESSION_ABSOLUTE_SECONDS + 60) * 1000));

    for (const [method, path] of routes) {
      const before = await gamesCount();
      const auditBefore = (await client.query<{ n: string }>('select count(*) as n from admin_audit_logs')).rows[0]?.n ?? '0';

      for (const headers of [{}, { cookie: `${COOKIE_NAME}=garbage` }, { cookie: `${COOKIE_NAME}=${expiredToken}` }]) {
        const init: RequestInit = {
          method,
          headers: { 'content-type': 'application/json', ...headers },
        };
        if (method === 'POST' || method === 'PATCH') {
          init.body = JSON.stringify({ id: 'chai-catch', name: 'Chai Catch' });
        }
        const res = await app().request(path, init);
        expect(res.status, `${method} ${path}`).toBe(401);
        expect(errorBodySchema.parse(await res.json()).code).toBe('UNAUTHENTICATED');
      }

      expect(await gamesCount()).toBe(before);
      const auditAfter = (await client.query<{ n: string }>('select count(*) as n from admin_audit_logs')).rows[0]?.n ?? '0';
      expect(auditAfter).toBe(auditBefore);
    }
  });
});

describe('GET /v1/admin/games', () => {
  it('lists exactly the seeded game, parsed with gamesListResponseSchema', async () => {
    const res = await app().request('/v1/admin/games', { headers: cookie() });
    expect(res.status).toBe(200);
    const body = gamesListResponseSchema.parse(await res.json());
    expect(body.games).toHaveLength(1);
    const poured = one(body.games);
    expect(poured.id).toBe('perfect-pour');
    expect(poured.name).toBe('Perfect Pour');
    expect(poured.isActive).toBe(true);
    expect(poured.version).toBe(1);
    expect(poured.defaultConfig).toEqual({});
    expect(gameSchema.safeParse(poured).success).toBe(true);
  });
});

describe('POST /v1/admin/games', () => {
  it('registers a trimmed name inactive at version 1, audits GAME_CREATED, and orders the list', async () => {
    const before = await gamesCount();
    const createdBefore = await auditRows('GAME_CREATED');

    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: ' Chai Catch ' }, cookie());
    expect(res.status).toBe(201);
    const body = gameSchema.parse(await res.json());
    expect(body.id).toBe('chai-catch');
    expect(body.name).toBe('Chai Catch');
    expect(body.description).toBe('');
    expect(body.isActive).toBe(false);
    expect(body.version).toBe(1);
    expect(body.defaultConfig).toEqual({});

    const rows = await auditRows('GAME_CREATED');
    expect(rows).toHaveLength(createdBefore.length + 1);
    expect(rows[createdBefore.length]?.target_id).toBe('chai-catch');
    expect(rows[createdBefore.length]?.payload_json).toEqual({ name: 'Chai Catch' });

    expect(await gamesCount()).toBe(before + 1);

    const list = gamesListResponseSchema.parse(await (await app().request('/v1/admin/games', { headers: cookie() })).json());
    expect(list.games).toHaveLength(before + 1);
    expect(list.games[0]?.id).toBe('perfect-pour');
    const added = list.games.find((g) => g.id === 'chai-catch');
    if (!added) throw new Error('expected chai-catch in the list');
    expect(added.id).toBe('chai-catch');
    expect(added.version).toBe(1);
    expect(added.isActive).toBe(false);
  });

  it('stores a description and a config object exactly', async () => {
    const res = await postJson('/v1/admin/games', { id: 'spice-sip', name: 'Spice Sip', description: '  A masala chai.  ', defaultConfig: { speed: 3, sugar: 'spoon' } }, cookie());
    expect(res.status).toBe(201);
    const body = gameSchema.parse(await res.json());
    expect(body.description).toBe('A masala chai.');
    expect(body.defaultConfig).toEqual({ speed: 3, sugar: 'spoon' });
  });

  it('rejects a duplicate id with 409 and writes nothing', async () => {
    const before = await gamesCount();
    const createdBefore = await auditRows('GAME_CREATED');

    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'Again' }, cookie());
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('CONFLICT');
    expect(await gamesCount()).toBe(before);
    expect(await auditRows('GAME_CREATED')).toHaveLength(createdBefore.length);
  });

  it('rejects perfect-pour too (it already exists), with no second audit row', async () => {
    const before = await gamesCount();
    const createdBefore = await auditRows('GAME_CREATED');

    const res = await postJson('/v1/admin/games', { id: 'perfect-pour', name: 'Nope' }, cookie());
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).code).toBe('CONFLICT');
    expect(await gamesCount()).toBe(before);
    expect(await auditRows('GAME_CREATED')).toHaveLength(createdBefore.length);
  });

  const invalidIds: unknown[] = ['ab', 'Chai', 'chai_catch', '-chai', 'chai-', 'chai--catch', 'a'.repeat(41), ''];
  for (const id of invalidIds) {
    it(`rejects id ${JSON.stringify(String(id))} with 400`, async () => {
      const before = await gamesCount();
      const res = await postJson('/v1/admin/games', { id, name: 'X' }, cookie());
      expect(res.status).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
      expect(await gamesCount()).toBe(before);
    });
  }

  const missingName: unknown[] = [{ id: 'chai-catch' }, { id: 'chai-catch', name: '' }, { id: 'chai-catch', name: '   ' }];
  for (const body of missingName) {
    it(`rejects name ${JSON.stringify(JSON.stringify(body))} with 400`, async () => {
      const before = await gamesCount();
      const res = await postJson('/v1/admin/games', body, cookie());
      expect(res.status).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
      expect(await gamesCount()).toBe(before);
    });
  }

  it('rejects a 61-character name with 400', async () => {
    const before = await gamesCount();
    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'x'.repeat(61) }, cookie());
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    expect(await gamesCount()).toBe(before);
  });

  it('rejects a 281-character description with 400', async () => {
    const before = await gamesCount();
    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'X', description: 'x'.repeat(281) }, cookie());
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    expect(await gamesCount()).toBe(before);
  });

  it('rejects the extra key isActive with 400', async () => {
    const before = await gamesCount();
    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'X', isActive: true }, cookie());
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    expect(await gamesCount()).toBe(before);
  });

  for (const config of [[], 'x', null]) {
    it(`rejects defaultConfig ${JSON.stringify(config)} with 400`, async () => {
      const before = await gamesCount();
      const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'X', defaultConfig: config }, cookie());
      expect(res.status).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
      expect(await gamesCount()).toBe(before);
    });
  }

  it('rejects a defaultConfig object over 16384 characters with 400', async () => {
    const over = { data: 'x'.repeat(16385) };
    const before = await gamesCount();
    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'X', defaultConfig: over }, cookie());
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    expect(await gamesCount()).toBe(before);
  });

  it('rejects a missing id and a missing name with 400', async () => {
    const before = await gamesCount();
    const res = await postJson('/v1/admin/games', { name: 'X' }, cookie());
    expect(res.status).toBe(400);
    const res2 = await postJson('/v1/admin/games', { id: 'chai-catch' }, cookie());
    expect(res2.status).toBe(400);
    expect(await gamesCount()).toBe(before);
  });

  it('rejects a non-JSON body and an empty body with 400', async () => {
    const before = await gamesCount();
    const res = await app().request('/v1/admin/games', { method: 'POST', headers: { 'content-type': 'application/json', ...cookie() }, body: 'not json' });
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    const res2 = await app().request('/v1/admin/games', { method: 'POST', headers: { 'content-type': 'application/json', ...cookie() } });
    expect(res2.status).toBe(400);
    expect(errorBodySchema.parse(await res2.json()).code).toBe('VALIDATION_ERROR');
    expect(await gamesCount()).toBe(before);
  });
});

describe('PATCH /v1/admin/games', () => {
  beforeAll(async () => {
    // Ensure chai-catch exists (POST describe creates it first; if already there this is a harmless 409).
    const res = await postJson('/v1/admin/games', { id: 'chai-catch', name: 'Chai Catch' }, cookie());
    expect([201, 409]).toContain(res.status);
  });

  it('changes name, description and isActive together, keeps version 1, audits exactly three fields', async () => {
    const updatedBefore = await auditRows('GAME_UPDATED');

    const res = await patchJson('/v1/admin/games/chai-catch', { name: ' Catch Tea ', description: '  Great tea  ', isActive: true }, cookie());
    expect(res.status).toBe(200);
    const body = gameSchema.parse(await res.json());
    expect(body.name).toBe('Catch Tea');
    expect(body.description).toBe('Great tea');
    expect(body.isActive).toBe(true);
    expect(body.version).toBe(1);

    const rows = await auditRows('GAME_UPDATED');
    expect(rows).toHaveLength(updatedBefore.length + 1);
    const changes = (rows[rows.length - 1]?.payload_json as { changes: Record<string, { from: unknown; to: unknown }> }).changes;
    expect(Object.keys(changes).sort()).toEqual(['description', 'isActive', 'name']);
    expect(changes.name).toEqual({ from: 'Chai Catch', to: 'Catch Tea' });
    expect(changes.description).toEqual({ from: '', to: 'Great tea' });
    expect(changes.isActive).toEqual({ from: false, to: true });
    expect(changes.version).toBeUndefined();
  });

  it('PATCH { isActive: true } then { isActive: false } each write one audit row', async () => {
    // Start from isActive: false so both patches below really change state.
    await patchJson('/v1/admin/games/chai-catch', { isActive: false }, cookie());
    const updatedBefore = await auditRows('GAME_UPDATED');

    const res = await patchJson('/v1/admin/games/chai-catch', { isActive: true }, cookie());
    expect(res.status).toBe(200);
    const res2 = await patchJson('/v1/admin/games/chai-catch', { isActive: false }, cookie());
    expect(res2.status).toBe(200);

    const rows = await auditRows('GAME_UPDATED');
    expect(rows).toHaveLength(updatedBefore.length + 2);
    expect((await gameRow('chai-catch')).version).toBe(1);
  });

  it('PATCH { defaultConfig: { speed: 2 } } raises version to 2 with a version change in the audit but no config text', async () => {
    const res = await patchJson('/v1/admin/games/chai-catch', { defaultConfig: { speed: 2 } }, cookie());
    expect(res.status).toBe(200);
    const body = gameSchema.parse(await res.json());
    expect(body.version).toBe(2);
    expect(body.defaultConfig).toEqual({ speed: 2 });

    const rows = await auditRows('GAME_UPDATED');
    const latest = rows[rows.length - 1];
    if (!latest) throw new Error('expected an audit row');
    const payload = latest.payload_json as { changes: Record<string, unknown> };
    expect(payload.changes.version).toEqual({ from: 1, to: 2 });
    expect(payload.changes.speed).toBeUndefined();
    const payloadText = JSON.stringify(payload);
    expect(payloadText).not.toContain('speed');
  });

  it('repeating the same config patch changes nothing and writes no audit row', async () => {
    const updatedBefore = await auditRows('GAME_UPDATED');

    const res = await patchJson('/v1/admin/games/chai-catch', { defaultConfig: { speed: 2 } }, cookie());
    expect(res.status).toBe(200);
    expect(gameSchema.parse(await res.json()).version).toBe(2);
    const after = await auditRows('GAME_UPDATED');
    expect(after).toHaveLength(updatedBefore.length);
    expect((await gameRow('chai-catch')).version).toBe(2);
  });

  it('a config patch with keys in a different order changes nothing', async () => {
    const updatedBefore = await auditRows('GAME_UPDATED');

    const res = await patchJson('/v1/admin/games/chai-catch', { defaultConfig: { speed: 3, nested: { a: [1, 2] } } }, cookie());
    expect(res.status).toBe(200);
    expect(gameSchema.parse(await res.json()).version).toBe(3);
    const same = await patchJson('/v1/admin/games/chai-catch', { defaultConfig: { nested: { a: [1, 2] }, speed: 3 } }, cookie());
    expect(same.status).toBe(200);
    expect(gameSchema.parse(await same.json()).version).toBe(3);
    const after = await auditRows('GAME_UPDATED');
    expect(after).toHaveLength(updatedBefore.length + 1);
  });

  it('a config patch where only an array order changed raises version to 4', async () => {
    const res = await patchJson('/v1/admin/games/chai-catch', { defaultConfig: { nested: { a: [2, 1] } } }, cookie());
    expect(res.status).toBe(200);
    expect(gameSchema.parse(await res.json()).version).toBe(4);
  });

  it('a no-op patch changes nothing and writes no audit row', async () => {
    const before = await gameRow('chai-catch');
    const updatedBefore = await auditRows('GAME_UPDATED');

    const res = await patchJson('/v1/admin/games/chai-catch', { name: 'Catch Tea', description: 'Great tea', isActive: false }, cookie());
    expect(res.status).toBe(200);
    const after = await gameRow('chai-catch');
    expect(after.name).toBe(before.name);
    expect(after.description).toBe(before.description);
    expect(after.is_active).toBe(before.is_active);
    expect(after.version).toBe(before.version);
    expect(await auditRows('GAME_UPDATED')).toHaveLength(updatedBefore.length);
  });

  const badPatches: [string, unknown][] = [
    ['{}', {}],
    ['version: 5', { version: 5 }],
    ['id: x', { id: 'x' }],
    ['createdAt', { createdAt: '2026-12-14T00:00:00.000Z' }],
    ['name empty', { name: '' }],
    ['name 61 chars', { name: 'x'.repeat(61) }],
    ['isActive not boolean', { isActive: 'yes' }],
    ['defaultConfig array', { defaultConfig: [] }],
    ['defaultConfig null', { defaultConfig: null }],
    ['non-JSON body', 'not json'],
  ];
  for (const [label, body] of badPatches) {
    it(`rejects patch ${label} with 400 and writes nothing`, async () => {
      const before = await gameRow('chai-catch');
      const updatedBefore = await auditRows('GAME_UPDATED');
      const res = await patchJson('/v1/admin/games/chai-catch', body, cookie());
      expect(res.status, label).toBe(400);
      expect(errorBodySchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
      const after = await gameRow('chai-catch');
      expect(after.name).toBe(before.name);
      expect(after.description).toBe(before.description);
      expect(after.is_active).toBe(before.is_active);
      expect(after.version).toBe(before.version);
      expect(after.default_config_json).toEqual(before.default_config_json);
      expect(await auditRows('GAME_UPDATED')).toHaveLength(updatedBefore.length);
    });
  }

  it('rejects PATCH /games/does-not-exist and PATCH /games/Bad_Id with 404', async () => {
    const res = await patchJson('/v1/admin/games/does-not-exist', { name: 'Nope' }, cookie());
    expect(res.status).toBe(404);
    expect(errorBodySchema.parse(await res.json()).code).toBe('NOT_FOUND');
    const res2 = await patchJson('/v1/admin/games/Bad_Id', { name: 'Nope' }, cookie());
    expect(res2.status).toBe(404);
    expect(errorBodySchema.parse(await res2.json()).code).toBe('NOT_FOUND');
  });
});

describe('independence', () => {
  it('a patch on chai-catch never touches perfect-pour', async () => {
    const pourBefore = await gameRow('perfect-pour');
    const updatedBefore = await auditRows('GAME_UPDATED');

    await patchJson('/v1/admin/games/chai-catch', { name: 'Changed Chai' }, cookie());

    const pourAfter = await gameRow('perfect-pour');
    expect(pourAfter).toMatchObject(pourBefore);
    expect((await gameRow('chai-catch')).name).toBe('Changed Chai');
    expect(await auditRows('GAME_UPDATED')).toHaveLength(updatedBefore.length + 1);
  });
});

describe('concurrency', () => {
  it('two simultaneous PATCHes with different configs both return 200 and end at version +2', async () => {
    const before = await gameRow('chai-catch');
    const baseVersion = before.version;
    const [a, b] = await Promise.all([
      concurrentApp().request('/v1/admin/games/chai-catch', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${sessionToken}` },
        body: JSON.stringify({ defaultConfig: { speed: 5 } }),
      }),
      concurrentApp().request('/v1/admin/games/chai-catch', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${sessionToken}` },
        body: JSON.stringify({ defaultConfig: { speed: 6 } }),
      }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((await gameRow('chai-catch')).version).toBe(baseVersion + 2);
  });

  it('two simultaneous POSTs with the same id give exactly one 201 and one 409, one row', async () => {
    const before = await gamesCount();
    const post = () =>
      concurrentApp().request('/v1/admin/games', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${sessionToken}` },
        body: JSON.stringify({ id: 'tea-time', name: 'Tea Time' }),
      });
    const [a, b] = await Promise.all([post(), post()]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(await gamesCount()).toBe(before + 1);
  });
});
