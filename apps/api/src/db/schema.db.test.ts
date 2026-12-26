// Needs Postgres: run with `pnpm test:db`.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from './test-db';

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('expected a row');
  return row;
}

let client: pg.Client;
let drop: () => Promise<void>;

/** Run a statement and return the Postgres error message, or null when it succeeds. */
async function failure(sql: string, params: unknown[] = []): Promise<string | null> {
  try {
    await client.query(sql, params);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

async function insertTenant(slug: string): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into tenants (slug, name, owner_email, password_hash) values ($1, $1, $1 || '@test.in', 'x') returning id`,
    [slug],
  );
  return one(res.rows).id;
}

async function insertAdmin(email: string): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into admins (email, password_hash) values ($1, 'x') returning id`,
    [email],
  );
  return one(res.rows).id;
}

async function insertOrder(tenantId: string, amountPaise: number): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into payment_orders (tenant_id, amount_paise) values ($1, $2) returning id`,
    [tenantId, amountPaise],
  );
  return one(res.rows).id;
}

beforeAll(async () => {
  ({ client, drop } = await createTestDatabase());
});
afterAll(() => drop());

describe('schema', () => {
  it('creates every table in spec 9.1 and the coupon tables, and no wallet', async () => {
    const res = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    const names = res.rows.map((r) => r.table_name);
    for (const t of [
      'admins', 'admin_audit_logs', 'admin_sessions', 'campaign_recipients', 'campaigns', 'cities', 'consent_audit_logs',
      'coupon_redemptions', 'coupons', 'email_tokens', 'game_sessions', 'games', 'platform_config',
      'platform_pricing', 'platform_secrets', 'players', 'tenant_daily_scans', 'tenant_games',
      'tenant_players', 'tenants', 'vouchers',
    ]) expect(names).toContain(t);
    expect(names).not.toContain('wallet_ledger');
  });

  it('keeps platform_config to one row', async () => {
    const text = `'t'`;
    const cols = `player_coming_soon_headline, player_coming_soon_subtext, partner_coming_soon_headline, partner_coming_soon_subtext, support_email`;
    expect(await failure(`insert into platform_config (id, ${cols}) values (2, ${text}, ${text}, ${text}, ${text}, ${text})`)).toMatch(
      /platform_config_singleton/,
    );
    expect(await failure(`insert into platform_config (${cols}) values (${text}, ${text}, ${text}, ${text}, ${text})`)).toBeNull();
    const live = await client.query<{ is_platform_live: boolean }>(`select is_platform_live from platform_config`);
    expect(live.rows).toEqual([{ is_platform_live: false }]);
  });

  it('seeds no pricing, accepts a free plan (0) and refuses a negative price', async () => {
    const count = await client.query<{ n: string }>(`select count(*) as n from platform_pricing`);
    expect(one(count.rows).n).toBe('0');
    const adminId = await insertAdmin('pricing@test.in');
    expect(
      await failure(`insert into platform_pricing (plan_paise, configured_by_admin_id) values (0, $1)`, [adminId]),
    ).toBeNull();
    expect(
      await failure(`insert into platform_pricing (plan_paise, configured_by_admin_id) values (-1, $1)`, [adminId]),
    ).toMatch(/platform_pricing_plan_paise/);
  });

  it('rejects values outside the spec enums', async () => {
    expect(await failure(`insert into tenants (slug, name, owner_email, password_hash, status) values ('s', 's', 's@t.in', 'x', 'GONE')`)).toMatch(
      /tenants_status/,
    );
    expect(await failure(`insert into platform_secrets (key_name, value_encrypted_aes256, encryption_key_version, masked_hint) values ('OTHER', 'x', 1, 'x')`)).toMatch(
      /platform_secrets_key_name/,
    );
  });

  it('refuses a duplicate game per tenant', async () => {
    const tenantId = await insertTenant('games');
    await client.query(`insert into games (id, name) values ('perfect-pour', 'Perfect Pour') on conflict do nothing`);
    const row = `insert into tenant_games (tenant_id, game_id, reward_title) values ($1, 'perfect-pour', 'Free chai')`;
    expect(await failure(row, [tenantId])).toBeNull();
    expect(await failure(row, [tenantId])).toMatch(/tenant_games_tenant_game/);
  });

  it('stores coupon codes upper case only and keeps the dates and percentage in range', async () => {
    const adminId = await insertAdmin('coupons@test.in');
    const insert = `insert into coupons (code, percent_off, starts_on, expires_on, max_uses, created_by_admin_id) values ($1, $2, $3, $4, $5, $6)`;
    const ok = ['CHAI10', 'A_B-C', 'X'.repeat(40)];
    for (const code of ok) expect(await failure(insert, [code, 10, null, '2027-01-31', 5, adminId]), code).toBeNull();
    expect(await failure(insert, ['chai10x', 10, null, '2027-01-31', 5, adminId])).toMatch(/coupons_code_upper/);
    expect(await failure(insert, ['AB', 10, null, '2027-01-31', 5, adminId])).toMatch(/coupons_code_length/);
    expect(await failure(insert, ['X'.repeat(41), 10, null, '2027-01-31', 5, adminId])).toMatch(/coupons_code_length/);
    expect(await failure(insert, ['NOPE1', 0, null, '2027-01-31', 5, adminId])).toMatch(/coupons_percent_off/);
    expect(await failure(insert, ['NOPE2', 101, null, '2027-01-31', 5, adminId])).toMatch(/coupons_percent_off/);
    expect(await failure(insert, ['NOPE3', 10, '2027-02-01', '2027-01-31', 5, adminId])).toMatch(/coupons_dates/);
    expect(await failure(insert, ['NOPE4', 10, null, '2027-01-31', 0, adminId])).toMatch(/coupons_max_uses/);
    expect(await failure(insert, ['CHAI10', 20, null, '2027-01-31', 5, adminId])).toMatch(/coupons_code_unique/);
  });

  it('allows one coupon use per cafe and one coupon per payment order', async () => {
    const adminId = await insertAdmin('redeem@test.in');
    const couponRes = await client.query<{ id: string }>(
      `insert into coupons (code, percent_off, expires_on, max_uses, created_by_admin_id) values ('ONCE', 50, '2027-01-31', 9, $1) returning id`,
      [adminId],
    );
    const couponId = one(couponRes.rows).id;
    const tenantId = await insertTenant('redeem');
    const first = await insertOrder(tenantId, 0);
    const second = await insertOrder(tenantId, 0);
    const redeem = `insert into coupon_redemptions (coupon_id, tenant_id, payment_order_id) values ($1, $2, $3)`;
    expect(await failure(redeem, [couponId, tenantId, first])).toBeNull();
    expect(await failure(redeem, [couponId, tenantId, second])).toMatch(/coupon_redemptions_coupon_tenant/);
    expect(await failure(redeem, [couponId, await insertTenant('redeem2'), first])).toMatch(/payment_order_id/);
  });

  it('records a free paid order of 0 with its discount, and refuses a negative amount', async () => {
    const tenantId = await insertTenant('free');
    const res = await client.query<{ discount_paise: number; status: string }>(
      `insert into payment_orders (tenant_id, amount_paise, status, paid_at) values ($1, 0, 'PAID', now()) returning discount_paise, status`,
      [tenantId],
    );
    expect(one(res.rows)).toEqual({ discount_paise: 0, status: 'PAID' });
    expect(
      await failure(`insert into payment_orders (tenant_id, amount_paise) values ($1, -1)`, [tenantId]),
    ).toMatch(/payment_orders_amount/);
  });

  it('refuses the removed DELIVERED status for a campaign recipient', async () => {
    const tenantId = await insertTenant('campaign');
    const playerId = one(
      (await client.query<{ id: string }>(`insert into players (google_sub_hmac) values ('hmac-1') returning id`)).rows,
    ).id;
    const campaignId = one(
      (
        await client.query<{ id: string }>(
          `insert into campaigns (tenant_id, scope, segment, template_id, recipient_count, idempotency_key) values ($1, 'CAFE_ONLY', 'ALL', 'phirse_cafe_offer_en', 1, 'c1') returning id`,
          [tenantId],
        )
      ).rows,
    ).id;
    const recipient = `insert into campaign_recipients (campaign_id, player_id, status) values ($1, $2, $3)`;
    expect(await failure(recipient, [campaignId, playerId, 'SENT'])).toBeNull();
    expect(await failure(`update campaign_recipients set status = 'DELIVERED' where campaign_id = $1`, [campaignId])).toMatch(
      /campaign_recipients_status/,
    );
  });

  it('keeps the admin audit log append-only', async () => {
    const adminId = await insertAdmin('audit@test.in');
    const id = one(
      (await client.query<{ id: string }>(`insert into admin_audit_logs (admin_id, action) values ($1, 'TEST') returning id`, [adminId])).rows,
    ).id;
    expect(await failure(`update admin_audit_logs set action = 'X' where id = $1`, [id])).toMatch(/append-only/);
    expect(await failure(`delete from admin_audit_logs where id = $1`, [id])).toMatch(/append-only/);
  });
});
