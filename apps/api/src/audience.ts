// Who a cafe's offers may reach. Analytics counts these people; campaigns send to them.
import { and, eq, isNull, lt, or, type SQL } from 'drizzle-orm';
import { players, tenantPlayers } from './db/schema';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Spec 5.3: one offer in 7 days from anyone, and one in 14 days from the same cafe. */
const ANY_PAUSE_MS = 7 * DAY_MS;
const SAME_PAUSE_MS = 14 * DAY_MS;

/** People who agreed to this cafe's offers and have not opted out or been erased. Join `players` to `tenant_players`. */
export function agreedToCafe(tenantId: string): SQL | undefined {
  return and(
    eq(tenantPlayers.tenantId, tenantId),
    eq(tenantPlayers.consentCafeMarketing, true),
    eq(players.globalOptOut, false),
    isNull(players.erasedAt),
  );
}

/** Outside both pauses for an offer from their own cafe. */
export function outsideCafePauses(now: Date): SQL | undefined {
  return and(
    or(isNull(players.lastBlastedAt), lt(players.lastBlastedAt, new Date(now.getTime() - ANY_PAUSE_MS))),
    or(
      isNull(tenantPlayers.lastBlastedByTenantAt),
      lt(tenantPlayers.lastBlastedByTenantAt, new Date(now.getTime() - SAME_PAUSE_MS)),
    ),
  );
}
