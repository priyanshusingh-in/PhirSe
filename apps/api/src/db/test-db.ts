import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from './run-migrations';

/** Create a new migrated database inside the test Postgres, so test files never share rows. */
export async function createTestDatabase(): Promise<{ url: string; client: pg.Client; drop: () => Promise<void> }> {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL is not set: run this with `pnpm test:db`');

  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`create database ${name}`);

  const url = new URL(base);
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  await runMigrations(client);

  return {
    url: url.toString(),
    client,
    drop: async () => {
      await client.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}
