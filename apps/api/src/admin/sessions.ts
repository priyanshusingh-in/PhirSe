import { eq, lte } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { admins, adminSessions } from '../db/schema.ts';
import { sha256Hex } from '../crypto.ts';

export const SESSION_ABSOLUTE_SECONDS = 8 * 60 * 60;
export const SESSION_IDLE_SECONDS = 30 * 60;

function base64urlNoPad(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Create a session for an admin. Returns the plain token (the only time it exists in plain form). */
export async function createSession(db: Db, adminId: string, now: Date): Promise<string> {
  const token = base64urlNoPad(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_SECONDS * 1000);

  await db.delete(adminSessions).where(lte(adminSessions.expiresAt, now));
  await db.insert(adminSessions).values({
    adminId,
    tokenHash,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });
  return token;
}

/** Find a session by token. Returns null when missing, expired or idle; renews `last_seen_at` on a hit. */
export async function findSession(
  db: Db,
  token: string,
  now: Date,
): Promise<{ sessionId: string; admin: { id: string; email: string } } | null> {
  const tokenHash = await sha256Hex(token);
  const rows = await db
    .select({
      sessionId: adminSessions.id,
      adminId: adminSessions.adminId,
      expiresAt: adminSessions.expiresAt,
      lastSeenAt: adminSessions.lastSeenAt,
      email: admins.email,
    })
    .from(adminSessions)
    .innerJoin(admins, eq(admins.id, adminSessions.adminId))
    .where(eq(adminSessions.tokenHash, tokenHash))
    .limit(1);

  const session = rows[0];
  if (!session) return null;

  const idleCutoff = new Date(now.getTime() - SESSION_IDLE_SECONDS * 1000);
  if (session.expiresAt.getTime() <= now.getTime() || session.lastSeenAt.getTime() <= idleCutoff.getTime()) {
    await db.delete(adminSessions).where(eq(adminSessions.id, session.sessionId));
    return null;
  }

  await db.update(adminSessions).set({ lastSeenAt: now }).where(eq(adminSessions.id, session.sessionId));
  return { sessionId: session.sessionId, admin: { id: session.adminId, email: session.email } };
}

/** Delete a session by token. */
export async function deleteSession(db: Db, token: string): Promise<void> {
  const tokenHash = await sha256Hex(token);
  await db.delete(adminSessions).where(eq(adminSessions.tokenHash, tokenHash));
}
