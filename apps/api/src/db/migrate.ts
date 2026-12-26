// Apply migrations to DATABASE_URL: pnpm db:migrate
import pg from 'pg';
import { runMigrations } from './run-migrations.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await runMigrations(client);
  console.log('migrations applied');
} finally {
  await client.end();
}
