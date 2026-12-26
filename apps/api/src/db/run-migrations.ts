import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import type pg from 'pg';

/** Apply every pending migration. Node only: the Worker never migrates. */
export async function runMigrations(client: pg.Client): Promise<void> {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, '../../migrations') });
}
