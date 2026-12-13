import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema.ts';
import { createAdmin } from './create-admin.ts';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const silent = new Writable({
  write(_chunk: unknown, _encoding: unknown, callback: (error?: Error | null) => void) {
    callback();
  },
});

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');

  const pepper = process.env.PASSWORD_PEPPER;
  if (!pepper) throw new Error('PASSWORD_PEPPER is not set');

  const isTTY = process.stdin.isTTY;
  let email: string;
  let password: string;
  let repeat: string;

  if (isTTY) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    try {
      email = (await rl.question('Email: ')).trim();
      const silentRl = createInterface({ input: process.stdin, output: silent, terminal: true });
      try {
        password = (await silentRl.question('Password: ')).trim();
      } finally {
        silentRl.close();
      }
      const silentRl2 = createInterface({ input: process.stdin, output: silent, terminal: true });
      try {
        repeat = (await silentRl2.question('Repeat password: ')).trim();
      } finally {
        silentRl2.close();
      }
    } finally {
      rl.close();
    }
  } else {
    // Piped input: read lines through the async iterator so no lines are lost.
    const rl = createInterface({ input: process.stdin, terminal: false });
    const lines: string[] = [];
    for await (const line of rl) {
      lines.push(line.trim());
    }
    email = lines[0] ?? '';
    password = lines[1] ?? '';
    repeat = lines[2] ?? '';
  }

  if (password !== repeat) {
    process.stderr.write('Passwords do not match\n');
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    const admin = await createAdmin(db, pepper, { email, password });
    console.log(`Created admin ${admin.email} (${admin.id})`);
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
