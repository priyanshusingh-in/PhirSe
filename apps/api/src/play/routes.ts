import {
  CONSENT_VERSION,
  GAME_RULES,
  completeSessionRequestSchema,
  consentInputSchema,
  directoryQuerySchema,
  redeemPinRequestSchema,
  startSessionRequestSchema,
  type CafePage,
  type ConsentInput,
} from '@phirse/shared';
import { and, asc, count, eq, gt, gte, inArray, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { cache } from 'hono/cache';
import { branding, canServe, type Tenant } from '../cafe';
import { safeEqual, staffPinHash } from '../crypto';
import type { Conn } from '../db/client';
import { consentAuditLogs, games, pinLockouts, tenantDailyScans, tenantGames, tenantPlayers, tenants, vouchers } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { imagePath } from '../images';
import { body, clientIp, limit, requestTrace } from '../http';
import { indiaDay, startOfIndiaDay } from '../time';
import { completeRound, gameStatus, highScoreToday, startRound } from './rounds';
import { directory } from './directory';
import { findSession, requirePlayer } from '../auth/session';
import { erasureDay } from '../privacy/purge';
import { ownVoucher, settle, toVoucher } from './vouchers';

const START_LIMIT = { limit: 30, windowSeconds: 600 };
const SEARCH_LIMIT = { limit: 60, windowSeconds: 60 };
const PIN_ATTEMPTS = 3;
/** Three lockouts a day at one cafe; after that only the counter can redeem. */
const PIN_DAY_LIMIT = { limit: 9, windowSeconds: 86_400 };
const PIN_LOCK_MS = 5 * 60 * 1000;
/** Wrong PINs one cafe may take in an India day, across all its players (`pin_lockouts` holds one row per wrong PIN). */
const PIN_FAILURES_PER_DAY = 60;

type PlayContext = Context<{ Bindings: Env }>;

async function cafeBySlug(db: Conn, slug: string): Promise<Tenant> {
  const [cafe] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
  if (!cafe) throw new AppError('NOT_FOUND', 'No cafe at this address');
  return cafe;
}

async function cafeById(db: Conn, id: string): Promise<Tenant> {
  const [cafe] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
  if (!cafe) throw new AppError('NOT_FOUND', 'Cafe not found');
  return cafe;
}

async function offeredGames(db: Conn, tenantId: string) {
  const rows = await db
    .select({
      id: games.id,
      name: games.name,
      description: games.description,
      rewardTitle: tenantGames.rewardTitle,
      dailyRedemptionLimit: tenantGames.dailyRedemptionLimit,
      maxWinsPerPlayerPerDay: tenantGames.maxWinsPerPlayerPerDay,
      maxPlaysPerPlayerPerDay: tenantGames.maxPlaysPerPlayerPerDay,
    })
    .from(tenantGames)
    .innerJoin(games, eq(games.id, tenantGames.gameId))
    .where(and(eq(tenantGames.tenantId, tenantId), eq(tenantGames.isEnabled, true), eq(games.isActive, true)))
    .orderBy(tenantGames.displayOrder, games.createdAt);
  return rows.filter((row) => GAME_RULES[row.id] !== undefined);
}

async function openCafe(db: Conn, slug: string): Promise<Tenant> {
  const cafe = await cafeBySlug(db, slug);
  if (!canServe(cafe, new Date()) || (await offeredGames(db, cafe.id)).length === 0) {
    throw new AppError('CAFE_UNAVAILABLE', 'This cafe is not taking players right now');
  }
  return cafe;
}

async function recordConsent(c: PlayContext, db: Conn, cafeId: string, playerId: string, consent: ConsentInput) {
  if (consent.textVersion !== CONSENT_VERSION) {
    throw new AppError('VALIDATION_ERROR', 'The consent text changed. Reload the page.');
  }
  const values = {
    consentCafeMarketing: consent.cafeMarketing,
    consentNetworkMarketing: consent.networkMarketing,
    consentVersion: consent.textVersion,
    consentTimestamp: new Date(),
  };
  const [before] = await db
    .select()
    .from(tenantPlayers)
    .where(and(eq(tenantPlayers.tenantId, cafeId), eq(tenantPlayers.playerId, playerId)));
  await db
    .insert(tenantPlayers)
    .values({ tenantId: cafeId, playerId, ...values })
    .onConflictDoUpdate({ target: [tenantPlayers.tenantId, tenantPlayers.playerId], set: values });

  const trace = await requestTrace(c, c.env.PLAYER_HMAC_PEPPER);
  const scopes = [
    { scope: `CAFE:${cafeId}`, now: consent.cafeMarketing, was: before?.consentCafeMarketing ?? false },
    { scope: 'NETWORK', now: consent.networkMarketing, was: before?.consentNetworkMarketing ?? false },
  ];
  // One row for each choice that was given or taken back. The log is append-only.
  for (const { scope, now, was } of scopes) {
    if (now === was) continue;
    await db.insert(consentAuditLogs).values({
      playerId,
      action: now ? 'OPT_IN' : 'OPT_OUT',
      scope,
      consentTextVersion: consent.textVersion,
      ...trace,
    });
  }
}

export function playRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env }>();

  app.get(
    '/cafes',
    async (c, next) => {
      await limit(deps, c.env, `cafes:ip:${clientIp(c)}`, [SEARCH_LIMIT]);
      await next();
    },
    // The list is the same for everyone. The Cache API exists on the deployed domain only, not in tests.
    cache({ cacheName: 'cafes', cacheControl: 'public, max-age=60', onCacheNotAvailable: false }),
    async (c) => {
      const query = directoryQuerySchema.safeParse(c.req.query());
      if (!query.success) throw new AppError('VALIDATION_ERROR', 'Check the search and try again');
      return c.json(await deps.openDb(c.env)((db) => directory(db, query.data)));
    },
  );

  /** A signed-in player at a cafe for the first time: its own two boxes, no new code. */
  app.post('/tenants/:slug/consent', async (c) => {
    const consent = await body(c, consentInputSchema);
    await deps.openDb(c.env)(async (db) => {
      const playerId = await requirePlayer(c, db);
      const cafe = await openCafe(db, c.req.param('slug'));
      await db.transaction((tx) => recordConsent(c, tx, cafe.id, playerId, consent));
    });
    return c.json({ ok: true });
  });

  app.get(
    '/tenants/:slug',
    async (c, next) => {
      // Public and a database round trip each time, so it is limited by IP like the cafe list.
      await limit(deps, c.env, `tenant:ip:${clientIp(c)}`, [SEARCH_LIMIT]);
      await next();
    },
    async (c) => {
      const page = await deps.openDb(c.env)(async (db): Promise<CafePage> => {
        const cafe = await cafeBySlug(db, c.req.param('slug'));
        const now = new Date();
        await db
          .insert(tenantDailyScans)
          .values({ tenantId: cafe.id, day: indiaDay(now), scans: 1 })
          .onConflictDoUpdate({
            target: [tenantDailyScans.tenantId, tenantDailyScans.day],
            set: { scans: sql`${tenantDailyScans.scans} + 1` },
          });
        const offered = await offeredGames(db, cafe.id);
        const session = await findSession(c, db);
        let visitor: CafePage['visitor'] = 'SIGNED_OUT';
        let deletionDate: string | null = null;
        let voucher: CafePage['voucher'] = null;
        if (session?.deleteRequestedAt) {
          visitor = 'DELETION_PENDING';
          deletionDate = erasureDay(session.deleteRequestedAt);
        } else if (session) {
          const playerId = session.playerId;
          const [known] = await db
            .select()
            .from(tenantPlayers)
            .where(and(eq(tenantPlayers.tenantId, cafe.id), eq(tenantPlayers.playerId, playerId)));
          visitor = known ? 'READY' : 'NEEDS_CONSENT';
          // Vouchers can last several days, so a player may hold more than one: the one that ends first is shown.
          const [next] = await db
            .select()
            .from(vouchers)
            .where(
              and(
                eq(vouchers.tenantId, cafe.id),
                eq(vouchers.playerId, playerId),
                gt(vouchers.expiresAt, now),
                inArray(vouchers.status, ['ACTIVE', 'PIN_LOCKED']),
              ),
            )
            .orderBy(asc(vouchers.expiresAt), asc(vouchers.createdAt))
            .limit(1);
          // The query leaves out ended vouchers; `settle` still lifts a PIN lock that has run out.
          if (next) voucher = toVoucher(await settle(db, next, now), cafe);
        }
        return {
          slug: cafe.slug,
          name: cafe.name,
          ...branding(cafe),
          imagePath: imagePath(cafe.imageKey),
          isOpen: canServe(cafe, now) && offered.length > 0,
          // The limits themselves are the owner's business and stay here.
          games: await Promise.all(
            offered.map(async ({ id, name, description, rewardTitle, ...limits }) => ({
              id,
              name,
              description,
              rewardTitle,
              status: await gameStatus(db, cafe.id, { id, ...limits }, session?.playerId ?? null, now),
            })),
          ),
          highScoreToday: await highScoreToday(db, cafe.id, now),
          visitor,
          deletionDate,
          voucher,
        };
      });
      return c.json(page);
    },
  );

  app.post('/sessions/start', async (c) => {
    const input = await body(c, startSessionRequestSchema);
    const started = await deps.openDb(c.env)(async (db) => {
      const playerId = await requirePlayer(c, db);
      await limit(deps, c.env, `round:${playerId}`, [START_LIMIT]);
      return startRound(db, await openCafe(db, input.slug), playerId, input.gameId);
    });
    return c.json(started);
  });

  app.post('/sessions/complete', async (c) => {
    const input = await body(c, completeSessionRequestSchema);
    const result = await deps.openDb(c.env)(async (db) => {
      const playerId = await requirePlayer(c, db);
      return completeRound(db, (id) => cafeById(db, id), playerId, input.sessionToken, input.telemetry);
    });
    return c.json(result);
  });

  const voucherId = (value: string): string => {
    if (!/^[0-9a-f-]{36}$/.test(value)) throw new AppError('NOT_FOUND', 'Voucher not found');
    return value;
  };

  app.get('/vouchers/:id/status', async (c) => {
    const id = voucherId(c.req.param('id'));
    const voucher = await deps.openDb(c.env)(async (db) => {
      const found = await ownVoucher(db, id, await requirePlayer(c, db));
      if (!found) throw new AppError('NOT_FOUND', 'Voucher not found');
      return toVoucher(found.row, found.cafe);
    });
    return c.json(voucher);
  });

  app.post('/vouchers/:id/redeem-pin', async (c) => {
    const id = voucherId(c.req.param('id'));
    const { pin } = await body(c, redeemPinRequestSchema);
    const voucher = await deps.openDb(c.env)(async (db) => {
      const playerId = await requirePlayer(c, db);
      const found = await ownVoucher(db, id, playerId);
      if (!found) throw new AppError('NOT_FOUND', 'Voucher not found');
      const { row, cafe } = found;
      if (row.status === 'REDEEMED') throw new AppError('VOUCHER_REDEEMED', 'This voucher was already used');
      if (row.status === 'EXPIRED') throw new AppError('VOUCHER_EXPIRED', 'This voucher has expired');
      const locked = new AppError('PIN_LOCKED', 'Too many wrong PINs. Wait 5 minutes.');
      if (row.status === 'PIN_LOCKED') throw locked;
      if (cafe.staffPinHash === null) throw new AppError('PIN_NOT_SET', 'This cafe redeems vouchers at the counter');

      await limit(deps, c.env, `pin:${cafe.id}:${playerId}`, [PIN_DAY_LIMIT]);
      const now = new Date();
      const stillActive = and(eq(vouchers.id, row.id), eq(vouchers.status, 'ACTIVE'));
      // Each try is counted before the PIN is compared, so parallel tries cannot get past three.
      const [counted] = await db
        .update(vouchers)
        .set({ pinFailedAttempts: sql`${vouchers.pinFailedAttempts} + 1` })
        .where(and(stillActive, sql`${vouchers.pinFailedAttempts} < ${PIN_ATTEMPTS}`))
        .returning({ attempts: vouchers.pinFailedAttempts });
      if (!counted) throw locked;

      // Written before the compare and removed if right, so parallel guesses from many accounts all see each other.
      const [guess] = await db.insert(pinLockouts).values({ tenantId: cafe.id, lockedAt: now }).returning({ id: pinLockouts.id });
      if (!guess) throw new Error('pin guess not recorded');
      const [failures] = await db
        .select({ n: count() })
        .from(pinLockouts)
        .where(and(eq(pinLockouts.tenantId, cafe.id), gte(pinLockouts.lockedAt, startOfIndiaDay(now))));
      if ((failures?.n ?? 0) > PIN_FAILURES_PER_DAY) {
        await db.delete(pinLockouts).where(eq(pinLockouts.id, guess.id));
        throw new AppError('PIN_LOCKED', 'Too many wrong PINs at this cafe today. Ask the counter to redeem by code, or try tomorrow.');
      }

      if (!safeEqual(await staffPinHash(c.env.STAFF_PIN_PEPPER, cafe.id, pin), cafe.staffPinHash)) {
        if (counted.attempts < PIN_ATTEMPTS) throw new AppError('PIN_INCORRECT', 'That PIN is not right');
        await db
          .update(vouchers)
          .set({ status: 'PIN_LOCKED', pinLockedUntil: new Date(now.getTime() + PIN_LOCK_MS), pinFailedAttempts: 0 })
          .where(stillActive);
        throw locked;
      }
      await db.delete(pinLockouts).where(eq(pinLockouts.id, guess.id));
      const [done] = await db
        .update(vouchers)
        .set({ status: 'REDEEMED', redeemedAt: now, redeemedByMode: 'PIN' })
        .where(stillActive)
        .returning();
      if (!done) throw new AppError('VOUCHER_REDEEMED', 'This voucher was already used');
      return toVoucher(done, cafe);
    });
    return c.json(voucher);
  });

  return app;
}
