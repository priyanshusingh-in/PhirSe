import type { Analytics, AnalyticsDays } from '@phirse/shared';
import { and, count, eq, gt, gte, isNotNull, sum, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { agreedToCafe, outsideCafePauses } from './audience';
import type { Conn } from './db/client';
import { gameSessions, otpVerifications, players, tenantDailyScans, tenantPlayers, vouchers } from './db/schema';
import { indiaDay, startOfIndiaDay } from './time';

/** Counts only: no number here can be traced to a person. The period includes today, in India time. */
export async function analytics(db: Conn, tenantId: string, days: AnalyticsDays, now: Date): Promise<Analytics> {
  const since = new Date(startOfIndiaDay(now).getTime() - (days - 1) * 24 * 60 * 60 * 1000);

  const total = async (table: PgTable, where: SQL | undefined) =>
    (await db.select({ n: count() }).from(table).where(where))[0]?.n ?? 0;
  const [scans] = await db
    .select({ n: sum(tenantDailyScans.scans) })
    .from(tenantDailyScans)
    .where(and(eq(tenantDailyScans.tenantId, tenantId), gte(tenantDailyScans.day, indiaDay(since))));
  const codes = and(eq(otpVerifications.tenantId, tenantId), gte(otpVerifications.createdAt, since));
  const won = and(eq(vouchers.tenantId, tenantId), gte(vouchers.createdAt, since));

  const audience = async (where: SQL | undefined) =>
    (
      await db
        .select({ n: count() })
        .from(tenantPlayers)
        .innerJoin(players, eq(players.id, tenantPlayers.playerId))
        .where(and(agreedToCafe(tenantId), where))
    )[0]?.n ?? 0;
  const all = await audience(undefined);
  const winners = await audience(gt(tenantPlayers.totalWins, 0));

  return {
    days,
    funnel: {
      scans: Number(scans?.n ?? 0),
      otpSent: await total(otpVerifications, codes),
      verified: await total(otpVerifications, and(codes, isNotNull(otpVerifications.verifiedAt))),
      played: await total(
        gameSessions,
        and(eq(gameSessions.tenantId, tenantId), eq(gameSessions.status, 'COMPLETED'), gte(gameSessions.startedAt, since)),
      ),
      wins: await total(vouchers, won),
      redeemed: await total(vouchers, and(won, eq(vouchers.status, 'REDEEMED'))),
    },
    audience: { all, winners, nonWinners: all - winners, eligibleNow: await audience(outsideCafePauses(now)) },
  };
}
