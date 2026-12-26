// Needs Postgres: run with `pnpm test:db`.
import { errorBodySchema, platformStatusSchema } from '@phirse/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { pgOpenDb } from './db/client';
import { seed } from './db/seed';
import { createTestDatabase } from './db/test-db';
import type { Env } from './env';

let client: pg.Client;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>;
const env = {} as Env;

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  app = createApp({ openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) });
  app.get('/v1/play/ping', (c) => c.json({ pong: true }));
  app.get('/v1/owner/ping', (c) => c.json({ pong: true }));
});
afterAll(() => drop());

const get = (path: string) => app.request(path, {}, env);

describe('Launch Gate', () => {
  it('is closed when no config row exists', async () => {
    const res = await get('/v1/play/ping');
    expect(res.status).toBe(503);
    expect(errorBodySchema.parse(await res.json()).code).toBe('PLATFORM_NOT_LIVE');
  });

  describe('after the bootstrap seed', () => {
    beforeAll(() => seed(client, 'help@test.in'));

    it('reports not live with both Coming Soon texts', async () => {
      const body = platformStatusSchema.parse(await (await get('/v1/platform/status')).json());
      expect(body.isLive).toBe(false);
      if (!body.isLive) {
        expect(body.comingSoon.supportEmail).toBe('help@test.in');
        expect(body.comingSoon.player.headline).not.toBe(body.comingSoon.partner.headline);
      }
    });

    it('stops player and owner routes with 503 PLATFORM_NOT_LIVE', async () => {
      for (const path of ['/v1/play/ping', '/v1/owner/ping']) {
        const res = await get(path);
        expect(res.status).toBe(503);
        expect(errorBodySchema.parse(await res.json()).code).toBe('PLATFORM_NOT_LIVE');
      }
    });

    it('answers the public price while closed: none yet, then the newest one', async () => {
      expect(await (await get('/v1/platform/price')).json()).toEqual({ monthlyPaise: null });
      const { rows } = await client.query<{ id: string }>("insert into admins (email, password_hash) values ('price@test.in', 'x') returning id");
      for (const [paise, seconds] of [[99900, 0], [49900, 1]]) {
        await client.query('insert into platform_pricing (plan_paise, configured_by_admin_id, created_at) values ($1, $2, now() + make_interval(secs => $3))', [paise, rows[0]?.id, seconds]);
      }
      expect(await (await get('/v1/platform/price')).json()).toEqual({ monthlyPaise: 49900 });
      await client.query('delete from platform_pricing');
      await client.query("delete from admins where email = 'price@test.in'");
    });

    it('keeps health, status, admin and privacy routes outside the gate', async () => {
      expect((await get('/health')).status).toBe(200);
      expect((await get('/v1/platform/status')).status).toBe(200);
      // Paths that match no route: 404 (not 503) shows the gate did not stop them.
      expect((await get('/v1/admin/anything')).status).toBe(404);
      expect((await get('/v1/privacy/anything')).status).toBe(404);
    });

    it('seeds the launch game and no pricing', async () => {
      const game = await client.query(`select id from games where id = 'perfect-pour'`);
      expect(game.rowCount).toBe(1);
      const pricing = await client.query(`select 1 from platform_pricing`);
      expect(pricing.rowCount).toBe(0);
    });

    it('is safe to seed twice', async () => {
      await seed(client, 'other@test.in');
      const rows = await client.query(`select support_email from platform_config`);
      expect(rows.rows).toEqual([{ support_email: 'help@test.in' }]);
    });

    it('opens the routes once the platform is live', async () => {
      await client.query(`update platform_config set is_platform_live = true`);
      expect(await (await get('/v1/platform/status')).json()).toEqual({ isLive: true });
      expect(await (await get('/v1/play/ping')).json()).toEqual({ pong: true });
      expect(await (await get('/v1/owner/ping')).json()).toEqual({ pong: true });
    });
  });
});
