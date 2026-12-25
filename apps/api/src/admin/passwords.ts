import { sql } from 'drizzle-orm';
import type { Conn } from '../db/client.ts';
import { passwordPrehash } from '../crypto.ts';

export const PASSWORD_COST = 10;

/** Hash a password: peppered pre-hash, then Postgres `crypt()` with bcrypt. The raw password never reaches the database. */
export async function hashPassword(db: Conn, pepper: string, password: string): Promise<string> {
  const prehash = await passwordPrehash(pepper, password);
  const result = await db.execute(sql`select crypt(${prehash}, gen_salt('bf', ${PASSWORD_COST}::int)) as hash`);
  return String(result.rows[0]?.hash);
}

/** Verify a password against a stored bcrypt hash. Returns true when it matches. */
export async function verifyPassword(db: Conn, pepper: string, password: string, storedHash: string): Promise<boolean> {
  const prehash = await passwordPrehash(pepper, password);
  const result = await db.execute(sql`select (crypt(${prehash}, ${storedHash}) = ${storedHash}) as ok`);
  return Boolean(result.rows[0]?.ok);
}
