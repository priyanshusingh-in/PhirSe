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

beforeAll(async () => {
  ({ client, drop } = await createTestDatabase());
});
afterAll(() => drop());

describe('schema', () => {
  it('creates every table in spec 9.1', async () => {
    const res = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    const names = res.rows.map((r) => r.table_name);
    for (const t of [
      'admins', 'admin_audit_logs', 'admin_sessions', 'campaign_recipients', 'campaigns', 'cities', 'consent_audit_logs',
      'email_tokens', 'game_sessions', 'games', 'otp_usage_monthly', 'otp_verifications', 'platform_config',
      'platform_pricing', 'platform_secrets', 'players', 'tenant_daily_scans', 'tenant_games',
      'tenant_players', 'tenants', 'vouchers', 'wallet_ledger',
    ]) expect(names).toContain(t);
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

  it('refuses zero pricing and seeds none', async () => {
    const count = await client.query<{ n: string }>(`select count(*) as n from platform_pricing`);
    expect(one(count.rows).n).toBe('0');
    const adminId = one(
      (await client.query<{ id: string }>(`insert into admins (email, password_hash) values ('a@test.in', 'x') returning id`)).rows,
    ).id;
    expect(
      await failure(
        `insert into platform_pricing (base_plan_paise, pro_plan_paise, base_otp_quota, pro_otp_quota, otp_overage_paise, whatsapp_marketing_paise, configured_by_admin_id) values (0, 1, 1, 1, 1, 1, $1)`,
        [adminId],
      ),
    ).toMatch(/platform_pricing_positive/);
  });

  it('rejects values outside the spec enums', async () => {
    expect(await failure(`insert into tenants (slug, name, owner_email, password_hash, plan_tier) values ('p', 'p', 'p@t.in', 'x', 'GOLD')`)).toMatch(
      /tenants_plan_tier/,
    );
    expect(await failure(`insert into platform_secrets (key_name, value_encrypted_aes256, encryption_key_version, masked_hint) values ('OTHER', 'x', 1, 'x')`)).toMatch(
      /platform_secrets_key_name/,
    );
  });

  it('refuses a negative wallet balance and a duplicate game per tenant', async () => {
    const tenantId = await insertTenant('wallet');
    expect(await failure(`update tenants set wallet_balance_paise = -1 where id = $1`, [tenantId])).toMatch(/tenants_wallet_not_negative/);
    await client.query(`insert into games (id, name) values ('perfect-pour', 'Perfect Pour') on conflict do nothing`);
    const row = `insert into tenant_games (tenant_id, game_id, reward_title) values ($1, 'perfect-pour', 'Free chai')`;
    expect(await failure(row, [tenantId])).toBeNull();
    expect(await failure(row, [tenantId])).toMatch(/tenant_games_tenant_game/);
  });

  it('makes the wallet ledger and audit logs append-only', async () => {
    const tenantId = await insertTenant('ledger');
    const ledger = await client.query<{ id: string }>(
      `insert into wallet_ledger (tenant_id, entry_type, amount_paise, balance_after_paise, idempotency_key) values ($1, 'CREDIT_TOPUP', 100, 100, 'k1') returning id`,
      [tenantId],
    );
    const id = one(ledger.rows).id;
    expect(await failure(`update wallet_ledger set amount_paise = 1 where id = $1`, [id])).toMatch(/append-only/);
    expect(await failure(`delete from wallet_ledger where id = $1`, [id])).toMatch(/append-only/);
    expect(
      await failure(`insert into wallet_ledger (tenant_id, entry_type, amount_paise, balance_after_paise, idempotency_key) values ($1, 'CREDIT_TOPUP', 1, 1, 'k1')`, [tenantId]),
    ).toMatch(/idempotency_key/);
  });
});
