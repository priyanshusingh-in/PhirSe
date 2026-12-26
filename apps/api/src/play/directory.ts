import { DIRECTORY_PAGE_SIZE, GAME_RULES, type CafeCard, type DirectoryQuery, type DirectoryResponse } from '@phirse/shared';
import { and, asc, eq, ilike, inArray, isNotNull, ne } from 'drizzle-orm';
import { branding, canServe } from '../cafe';
import { imagePath } from '../images';
import type { Conn } from '../db/client';
import { cities, games, tenantGames, tenants } from '../db/schema';

/** The reward of each cafe's first offered game. A cafe without one cannot be played at. */
async function firstRewards(db: Conn, tenantIds: string[]): Promise<Map<string, string>> {
  const rows = await db
    .select({ tenantId: tenantGames.tenantId, gameId: games.id, rewardTitle: tenantGames.rewardTitle })
    .from(tenantGames)
    .innerJoin(games, eq(games.id, tenantGames.gameId))
    .where(and(inArray(tenantGames.tenantId, tenantIds), eq(tenantGames.isEnabled, true), eq(games.isActive, true)))
    .orderBy(tenantGames.displayOrder, games.createdAt);
  const first = new Map<string, string>();
  for (const row of rows) {
    if (GAME_RULES[row.gameId] !== undefined && !first.has(row.tenantId)) first.set(row.tenantId, row.rewardTitle);
  }
  return first;
}

/**
 * The public list (spec 8.5): active cafes with a city and an address that the owner has not hidden. The email must
 * also be confirmed, so that nobody can put a made-up cafe on the list.
 */
export async function directory(db: Conn, query: DirectoryQuery): Promise<DirectoryResponse> {
  // `%` and `_` in a search are letters to find, not patterns.
  const search = query.search.replace(/[\\%_]/g, '\\$&');
  const rows = await db
    .select({ cafe: tenants, city: cities.name })
    .from(tenants)
    .innerJoin(cities, eq(cities.id, tenants.cityId))
    .where(
      and(
        eq(tenants.status, 'ACTIVE'),
        eq(tenants.isListed, true),
        isNotNull(tenants.emailVerifiedAt),
        isNotNull(tenants.address),
        ne(tenants.address, ''),
        search === '' ? undefined : ilike(tenants.name, `%${search}%`),
        query.city === undefined ? undefined : eq(tenants.cityId, query.city),
      ),
    )
    .orderBy(asc(tenants.name), asc(tenants.id))
    .limit(DIRECTORY_PAGE_SIZE + 1)
    .offset((query.page - 1) * DIRECTORY_PAGE_SIZE);

  const page = rows.slice(0, DIRECTORY_PAGE_SIZE);
  const rewards = await firstRewards(db, page.map((row) => row.cafe.id));
  const now = new Date();
  const cafes: CafeCard[] = page.map(({ cafe, city }) => ({
    slug: cafe.slug,
    name: cafe.name,
    accent: branding(cafe).accent,
    imagePath: imagePath(cafe.imageKey),
    area: cafe.area || null,
    city,
    address: cafe.address ?? '',
    rewardTitle: rewards.get(cafe.id) ?? null,
    isOpen: canServe(cafe, now) && rewards.has(cafe.id),
  }));
  const active = await db
    .select({ id: cities.id, name: cities.name })
    .from(cities)
    .where(eq(cities.isActive, true))
    .orderBy(asc(cities.name));
  return { cafes, cities: active, hasMore: rows.length > DIRECTORY_PAGE_SIZE };
}
