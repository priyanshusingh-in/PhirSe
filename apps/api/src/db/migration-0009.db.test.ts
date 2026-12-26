// Needs Postgres: run with `pnpm test:db`. Builds a database at migration 0008, then applies 0009 to it.
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRATIONS = resolve(import.meta.dirname, '../../migrations');
const LAST_BEFORE = '0008_add_plan_and_coupons';

/** A migrations folder holding the journal up to and including `lastTag`, so the database can stop before 0009. */
function migrationsUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'phirse-migrations-'));
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as { entries: { tag: string }[] };
  const end = journal.entries.findIndex((entry) => entry.tag === lastTag);
  const entries = journal.entries.slice(0, end + 1);
  mkdirSync(join(dir, 'meta'));
  writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries }));
  for (const entry of entries) cpSync(join(MIGRATIONS, `${entry.tag}.sql`), join(dir, `${entry.tag}.sql`));
  return dir;
}

describe('migration 0009 and paid wallet top-ups', () => {
  let client: pg.Client;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    const base = process.env.DATABASE_URL;
    if (!base) throw new Error('DATABASE_URL is not set: run this with `pnpm test:db`');
    const name = `t_${randomBytes(6).toString('hex')}`;
    const admin = new pg.Client({ connectionString: base });
    await admin.connect();
    await admin.query(`create database ${name}`);
    const url = new URL(base);
    url.pathname = `/${name}`;
    client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    await migrate(drizzle(client), { migrationsFolder: migrationsUpTo(LAST_BEFORE) });
    drop = async () => {
      await client.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    };
  });
  afterAll(() => drop());

  const kindColumnCount = async () =>
    (await client.query(`select 1 from information_schema.columns where table_name = 'payment_orders' and column_name = 'kind'`)).rows.length;

  it('stops, and drops nothing, when a top-up was paid', async () => {
    const tenant = await client.query<{ id: string }>(
      `insert into tenants (slug, name, owner_email, password_hash) values ('topup', 'Top-up Cafe', 'topup@test.in', 'x') returning id`,
    );
    await client.query(
      `insert into payment_orders (tenant_id, kind, amount_paise, status, paid_at) values ($1, 'TOPUP', 10000, 'PAID', now())`,
      [tenant.rows[0]?.id],
    );

    await expect(migrate(drizzle(client), { migrationsFolder: MIGRATIONS })).rejects.toThrow(/top-up orders exist/);
    expect(await kindColumnCount()).toBe(1);
  });

  it('applies once only unpaid top-ups are left, and removes them', async () => {
    await client.query(`update payment_orders set status = 'CREATED', paid_at = null where kind = 'TOPUP'`);

    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
    expect(await kindColumnCount()).toBe(0);
  });
});
