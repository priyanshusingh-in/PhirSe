import { and, eq, gt, lte } from 'drizzle-orm';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { sha256Hex } from '../crypto';
import type { Conn } from '../db/client';
import { playerSessions, players } from '../db/schema';
import type { Env } from '../env';
import { AppError } from '../errors';
import { randomToken } from '../http';
import { isMockMode } from '../providers';

const COOKIE = 'phirse_player';
const LIFETIME_SECONDS = 30 * 24 * 60 * 60;

/** A signed-in player. `deleteRequestedAt` is set while the account waits out its 30 days. */
export interface Session {
  playerId: string;
  deleteRequestedAt: Date | null;
}

export async function startPlayerSession(c: Context<{ Bindings: Env }>, db: Conn, playerId: string): Promise<void> {
  const token = randomToken();
  const now = new Date();
  await db.delete(playerSessions).where(lte(playerSessions.expiresAt, now));
  await db.insert(playerSessions).values({
    playerId,
    tokenHash: await sha256Hex(token),
    expiresAt: new Date(now.getTime() + LIFETIME_SECONDS * 1000),
  });
  // Lax, not Strict: the browser comes back from Google on a cross-site redirect, and Strict cookies would not follow.
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/v1',
    maxAge: LIFETIME_SECONDS,
    secure: !isMockMode(c.env),
  });
}

export async function endPlayerSession(c: Context<{ Bindings: Env }>, db: Conn): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await db.delete(playerSessions).where(eq(playerSessions.tokenHash, await sha256Hex(token)));
  deleteCookie(c, COOKIE, { path: '/v1', secure: !isMockMode(c.env) });
}

export async function findSession(c: Context, db: Conn): Promise<Session | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const [row] = await db
    .select({ playerId: playerSessions.playerId, deleteRequestedAt: players.deleteRequestedAt })
    .from(playerSessions)
    .innerJoin(players, eq(players.id, playerSessions.playerId))
    .where(and(eq(playerSessions.tokenHash, await sha256Hex(token)), gt(playerSessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/** The signed-in player who may play, read, and give consent. A pending deletion stops all of that. */
export async function requirePlayer(c: Context, db: Conn): Promise<string> {
  const session = await findSession(c, db);
  if (session === null) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  if (session.deleteRequestedAt !== null) {
    throw new AppError('ACCOUNT_DELETION_PENDING', 'This account is waiting to be deleted. Restore it to continue.');
  }
  return session.playerId;
}
