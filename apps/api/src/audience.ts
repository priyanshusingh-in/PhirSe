// Who a cafe's offers may reach. Analytics counts these people; campaigns send to them.
import {
  CAFE_COOLDOWN_DAYS,
  GLOBAL_COOLDOWN_DAYS,
  NETWORK_COOLDOWN_DAYS,
  type CampaignScope,
  type CampaignSegment,
} from '@phirse/shared';
import { and, eq, gt, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Conn } from './db/client';
import { players, tenantPlayers } from './db/schema';

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

const reachable = () =>
  and(eq(players.globalOptOut, false), isNull(players.erasedAt), isNull(players.deleteRequestedAt));

/** People who agreed to this cafe's offers and have not opted out or been erased. Join `players` to `tenant_players`. */
export function agreedToCafe(tenantId: string): SQL | undefined {
  return and(eq(tenantPlayers.tenantId, tenantId), eq(tenantPlayers.consentCafeMarketing, true), reachable());
}

/** Outside both pauses for an offer from their own cafe. */
export function outsideCafePauses(now: Date): SQL | undefined {
  return and(
    or(isNull(players.lastBlastedAt), lt(players.lastBlastedAt, daysBefore(now, GLOBAL_COOLDOWN_DAYS))),
    or(
      isNull(tenantPlayers.lastBlastedByTenantAt),
      lt(tenantPlayers.lastBlastedByTenantAt, daysBefore(now, CAFE_COOLDOWN_DAYS)),
    ),
  );
}

/** The players a campaign would go to now, each once. */
export async function audienceIds(
  db: Conn,
  tenantId: string,
  scope: CampaignScope,
  segment: CampaignSegment,
  now: Date,
): Promise<string[]> {
  if (scope === 'CAFE_ONLY') {
    const wins =
      segment === 'ALL' ? undefined : segment === 'WINNERS' ? gt(tenantPlayers.totalWins, 0) : eq(tenantPlayers.totalWins, 0);
    const rows = await db
      .select({ id: players.id })
      .from(tenantPlayers)
      .innerJoin(players, eq(players.id, tenantPlayers.playerId))
      .where(and(agreedToCafe(tenantId), outsideCafePauses(now), wins));
    return rows.map((row) => row.id);
  }
  // Network consent is per cafe row, so one player may have several. The cafe's own pause still applies.
  const rows = await db
    .select({ id: players.id })
    .from(players)
    .where(
      and(
        reachable(),
        or(isNull(players.lastBlastedAt), lt(players.lastBlastedAt, daysBefore(now, GLOBAL_COOLDOWN_DAYS))),
        or(isNull(players.lastNetworkBlastAt), lt(players.lastNetworkBlastAt, daysBefore(now, NETWORK_COOLDOWN_DAYS))),
        sql`exists (select 1 from ${tenantPlayers} where ${tenantPlayers.playerId} = ${players.id} and ${tenantPlayers.consentNetworkMarketing})`,
        sql`not exists (select 1 from ${tenantPlayers} where ${tenantPlayers.playerId} = ${players.id} and ${tenantPlayers.tenantId} = ${tenantId} and ${tenantPlayers.lastBlastedByTenantAt} >= ${daysBefore(now, CAFE_COOLDOWN_DAYS).toISOString()})`,
      ),
    );
  return rows.map((row) => row.id);
}
