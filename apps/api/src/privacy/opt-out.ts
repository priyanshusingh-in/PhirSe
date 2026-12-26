import { CONSENT_VERSION } from '@phirse/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { consentAuditLogs, players } from '../db/schema';

/** Stop every offer to this player. A second time changes nothing and logs nothing. */
export async function stopAllOffers(db: Db, playerId: string, trace: { ipHash?: string | null; userAgent?: string | null }) {
  await db.transaction(async (tx) => {
    const [changed] = await tx
      .update(players)
      .set({ globalOptOut: true })
      .where(and(eq(players.id, playerId), eq(players.globalOptOut, false), isNull(players.erasedAt)))
      .returning({ id: players.id });
    if (!changed) return;
    await tx
      .insert(consentAuditLogs)
      .values({ playerId, action: 'OPT_OUT', scope: 'ALL', consentTextVersion: CONSENT_VERSION, ...trace });
  });
}
