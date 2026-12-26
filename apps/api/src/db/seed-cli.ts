// Seed the bootstrap rows: SUPPORT_EMAIL=... DATABASE_URL=... pnpm db:seed
import pg from 'pg';
import { seed } from './seed.ts';

const url = process.env.DATABASE_URL;
const supportEmail = process.env.SUPPORT_EMAIL;
if (!url) throw new Error('DATABASE_URL is not set');
if (!supportEmail) throw new Error('SUPPORT_EMAIL is not set');

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await seed(client, supportEmail);
  console.log('seeded');
} finally {
  await client.end();
}
