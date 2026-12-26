import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema.ts';
import { createAdmin } from './create-admin.ts';
import { createInterface } from 'node:readline/promises';
import type { Interface } from 'node:readline/promises';
import { Writable } from 'node:stream';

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
    // One readline interface for all three answers: a new interface would lose buffered lines.
    // While a password is read, its echo is written to a muted stream; the prompt still goes to stdout.
    let muted = false;
    const output = new Writable({
      write(chunk: unknown, _encoding: unknown, callback: (error?: Error | null) => void) {
        if (!muted) process.stdout.write(chunk as string | Uint8Array);
        callback();
      },
    });

    const askHidden = async (rl: Interface, prompt: string): Promise<string> => {
      process.stdout.write(prompt);
      muted = true;
      const answer = await rl.question('');
      muted = false;
      process.stdout.write('\n');
      return answer;
    };

    const rl = createInterface({ input: process.stdin, output, terminal: true });
    try {
      email = (await rl.question('Email: ')).trim();
      password = await askHidden(rl, 'Password: ');
      repeat = await askHidden(rl, 'Repeat password: ');
    } finally {
      muted = false;
      rl.close();
    }
  } else {
    // Piped input: read lines through the async iterator so no lines are lost.
    // Only the email is trimmed: the login route does not trim passwords, so neither does the CLI.
    const rl = createInterface({ input: process.stdin, terminal: false });
    const lines: string[] = [];
    for await (const line of rl) {
      lines.push(line);
    }
    email = (lines[0] ?? '').trim();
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
