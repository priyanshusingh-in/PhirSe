// Hourly cleanup of rows that no longer do anything. Each rule keeps a row as long as a voucher or a consent record needs it.
import { and, eq, inArray, isNotNull, lt, notInArray } from 'drizzle-orm';
import type { Db } from './db/client';
import { emailTokens, gameSessions, pinLockouts, playerSessions, vouchers } from './db/schema';

/** Abandoned game sessions and wrong-PIN lockouts are kept this many days. */
export const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionCounts {
  emailTokens: number;
  playerSessions: number;
  pinLockouts: number;
  gameSessionsDeleted: number;
  gameSessionsTelemetryCleared: number;
}

/**
 * Email tokens and player sessions go as soon as they expire: an expired one can never be used again.
 * Lockouts and abandoned (never completed) game sessions go after KEEP_DAYS. A game session that a voucher
 * references is kept, and only its telemetry is cleared.
 */
export async function pruneExpired(db: Db, now: Date): Promise<RetentionCounts> {
  const old = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
  const tokens = await db.delete(emailTokens).where(lt(emailTokens.expiresAt, now)).returning({ id: emailTokens.id });
  const sessions = await db.delete(playerSessions).where(lt(playerSessions.expiresAt, now)).returning({ id: playerSessions.id });
  const lockouts = await db.delete(pinLockouts).where(lt(pinLockouts.lockedAt, old)).returning({ id: pinLockouts.id });

  const abandoned = and(eq(gameSessions.status, 'ACTIVE'), lt(gameSessions.startedAt, old));
  const referenced = inArray(gameSessions.id, db.select({ id: vouchers.sessionId }).from(vouchers));
  const cleared = await db
    .update(gameSessions)
    .set({ telemetryJson: null })
    .where(and(abandoned, referenced, isNotNull(gameSessions.telemetryJson)))
    .returning({ id: gameSessions.id });
  const deleted = await db
    .delete(gameSessions)
    .where(and(abandoned, notInArray(gameSessions.id, db.select({ id: vouchers.sessionId }).from(vouchers))))
    .returning({ id: gameSessions.id });

  return {
    emailTokens: tokens.length,
    playerSessions: sessions.length,
    pinLockouts: lockouts.length,
    gameSessionsDeleted: deleted.length,
    gameSessionsTelemetryCleared: cleared.length,
  };
}
