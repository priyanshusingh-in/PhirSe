// The 30-day wait after a deletion request ends here: the account is anonymised for good (spec 5.1). Rows stay,
// because the consent log refers to them, but nothing in them leads back to a person.
import { CONSENT_VERSION } from '@phirse/shared';
import { and, eq, isNotNull, isNull, lte, type SQL } from 'drizzle-orm';
import type { Conn, Db } from '../db/client';
import { consentAuditLogs, playerSessions, players, tenantPlayers } from '../db/schema';
import { indiaDay } from '../time';

export const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The day (India time) an account requested at `requestedAt` is erased. */
export const erasureDay = (requestedAt: Date): string => indiaDay(new Date(requestedAt.getTime() + RETENTION_DAYS * DAY_MS));

/** Requested at or before the cutoff, and not erased yet. */
const due = (cutoff: Date): SQL | undefined =>
  and(isNotNull(players.deleteRequestedAt), lte(players.deleteRequestedAt, cutoff), isNull(players.erasedAt));

/**
 * Erase every account whose 30 days have passed at `now`. One transaction per player. Returns how many were erased.
 * A player that fails is logged and left for the next run; the others still go ahead.
 */
export async function purgeDeletedPlayers(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  const ready = await db.select({ id: players.id }).from(players).where(due(cutoff));
  let erased = 0;
  for (const { id } of ready) {
    try {
      if (await db.transaction((tx) => eraseOne(tx, id, cutoff, now))) erased += 1;
    } catch (error) {
      console.error('erasure failed', error instanceof Error ? error.name : 'unknown');
    }
  }
  return erased;
}

/** Returns false when the player was already erased or restored in the meantime. */
async function eraseOne(tx: Conn, playerId: string, cutoff: Date, now: Date): Promise<boolean> {
  // The cutoff is checked again in the same statement, so a restore or a second run in parallel changes nothing.
  const [erased] = await tx
    .update(players)
    .set({
      googleSubHmac: `erased:${crypto.randomUUID()}`,
      emailEncryptedAes256: null,
      encryptionKeyVersion: null,
      globalOptOut: true,
      erasedAt: now,
    })
    .where(and(eq(players.id, playerId), due(cutoff)))
    .returning({ id: players.id });
  if (!erased) return false;
  await tx.delete(playerSessions).where(eq(playerSessions.playerId, playerId));
  await tx
    .update(tenantPlayers)
    .set({ consentCafeMarketing: false, consentNetworkMarketing: false })
    .where(eq(tenantPlayers.playerId, playerId));
  await tx.insert(consentAuditLogs).values({
    playerId,
    action: 'ERASURE',
    scope: 'ALL',
    consentTextVersion: CONSENT_VERSION,
    ipHash: null,
    userAgent: null,
  });
  // The consent log may keep its rows, but not the address or browser of this person.
  await tx
    .update(consentAuditLogs)
    .set({ ipHash: null, userAgent: null })
    .where(eq(consentAuditLogs.playerId, playerId));
  return true;
}
