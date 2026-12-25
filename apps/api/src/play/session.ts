import { and, eq, gt, lte } from 'drizzle-orm';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { sha256Hex } from '../crypto';
import type { Conn } from '../db/client';
import { playerSessions } from '../db/schema';
import { AppError } from '../errors';
import { randomToken } from '../http';
import type { Env } from '../env';
import { isMockMode } from '../providers';

const COOKIE = 'phirse_player';
const LIFETIME_SECONDS = 30 * 24 * 60 * 60;

export async function startPlayerSession(c: Context<{ Bindings: Env }>, db: Conn, playerId: string): Promise<void> {
  const token = randomToken();
  const now = new Date();
  await db.delete(playerSessions).where(lte(playerSessions.expiresAt, now));
  await db.insert(playerSessions).values({
    playerId,
    tokenHash: await sha256Hex(token),
    expiresAt: new Date(now.getTime() + LIFETIME_SECONDS * 1000),
  });
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/v1/play',
    maxAge: LIFETIME_SECONDS,
    secure: !isMockMode(c.env),
  });
}

export async function endPlayerSession(c: Context<{ Bindings: Env }>, db: Conn): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await db.delete(playerSessions).where(eq(playerSessions.tokenHash, await sha256Hex(token)));
  deleteCookie(c, COOKIE, { path: '/v1/play', secure: !isMockMode(c.env) });
}

export async function findPlayerId(c: Context, db: Conn): Promise<string | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const [row] = await db
    .select({ playerId: playerSessions.playerId })
    .from(playerSessions)
    .where(and(eq(playerSessions.tokenHash, await sha256Hex(token)), gt(playerSessions.expiresAt, new Date())))
    .limit(1);
  return row?.playerId ?? null;
}

export async function requirePlayer(c: Context, db: Conn): Promise<string> {
  const playerId = await findPlayerId(c, db);
  if (playerId === null) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return playerId;
}
