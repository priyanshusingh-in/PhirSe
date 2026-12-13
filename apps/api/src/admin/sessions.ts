import type { Db } from '../db/client.ts';
import { sha256Hex } from '../crypto.ts';

export const SESSION_ABSOLUTE_SECONDS = 8 * 60 * 60;
export const SESSION_IDLE_SECONDS = 30 * 60;

function base64urlNoPad(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type SessionRow = {
  session_id: string;
  admin_id: string;
  expires_at: string;
  last_seen_at: string;
  email: string;
};

function clientOf(db: Db): { query: (text: string, params?: unknown[]) => Promise<{ rows: SessionRow[] }> } {
  return (db as unknown as { $client: { query: (text: string, params?: unknown[]) => Promise<{ rows: SessionRow[] }> } }).$client;
}

/** Create a session for an admin. Returns the plain token (the only time it exists in plain form). */
export async function createSession(db: Db, adminId: string, now: Date): Promise<string> {
  const token = base64urlNoPad(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_SECONDS * 1000);

  const c = clientOf(db);
  await c.query(`delete from admin_sessions where expires_at <= $1`, [now.toISOString()]);
  await c.query(
    `insert into admin_sessions (id, admin_id, token_hash, created_at, last_seen_at, expires_at)
     values (gen_random_uuid(), $1, $2, $3, $3, $4)`,
    [adminId, tokenHash, now.toISOString(), expiresAt.toISOString()],
  );
  return token;
}

/** Find a session by token. Returns null when missing, expired or idle; renews `last_seen_at` on a hit. */
export async function findSession(
  db: Db,
  token: string,
  now: Date,
): Promise<{ sessionId: string; admin: { id: string; email: string } } | null> {
  const tokenHash = await sha256Hex(token);
  const c = clientOf(db);
  const result = await c.query(
    `select s.id as session_id, s.admin_id, s.expires_at, s.last_seen_at, a.email
     from admin_sessions s
     join admins a on a.id = s.admin_id
     where s.token_hash = $1
     limit 1`,
    [tokenHash],
  );
  const session = result.rows[0];
  if (!session) return null;

  const expiresAt = new Date(session.expires_at);
  const lastSeenAt = new Date(session.last_seen_at);
  const idleCutoff = new Date(now.getTime() - SESSION_IDLE_SECONDS * 1000);
  if (expiresAt.getTime() <= now.getTime() || lastSeenAt.getTime() <= idleCutoff.getTime()) {
    await c.query(`delete from admin_sessions where id = $1`, [session.session_id]);
    return null;
  }

  await c.query(`update admin_sessions set last_seen_at = $1 where id = $2`, [now.toISOString(), session.session_id]);
  return { sessionId: session.session_id, admin: { id: session.admin_id, email: session.email } };
}

/** Delete a session by token. */
export async function deleteSession(db: Db, token: string): Promise<void> {
  const tokenHash = await sha256Hex(token);
  const c = clientOf(db);
  await c.query(`delete from admin_sessions where token_hash = $1`, [tokenHash]);
}
