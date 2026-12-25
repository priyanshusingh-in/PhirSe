import {
  CONSENT_VERSION,
  GAME_RULES,
  completeSessionRequestSchema,
  consentInputSchema,
  directoryQuerySchema,
  redeemPinRequestSchema,
  sendOtpRequestSchema,
  startSessionRequestSchema,
  verifyOtpRequestSchema,
  type CafePage,
  type ConsentInput,
} from '@phirse/shared';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { cache } from 'hono/cache';
import { branding, type Tenant } from '../cafe';
import { encrypt, parseKeyRing, phoneHmac, safeEqual, sha256Hex, staffPinHash } from '../crypto';
import type { Conn } from '../db/client';
import { consentAuditLogs, games, players, tenantDailyScans, tenantGames, tenantPlayers, tenants, vouchers } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { body, clientIp, limit } from '../http';
import { createProviders } from '../providers';
import { indiaDay, startOfIndiaDay } from '../time';
import { checkOtp, sendOtp } from './otp';
import { completeRound, highScoreToday, startRound } from './rounds';
import { directory } from './directory';
import { endPlayerSession, findPlayerId, requirePlayer, startPlayerSession } from './session';
import { ownVoucher, settle, toVoucher } from './vouchers';

const PHONE_LIMITS = [
  { limit: 3, windowSeconds: 900 },
  { limit: 5, windowSeconds: 86_400 },
];
const IP_LIMIT = { limit: 10, windowSeconds: 900 };
const VERIFY_LIMIT = { limit: 30, windowSeconds: 900 };
const START_LIMIT = { limit: 30, windowSeconds: 600 };
const SEARCH_LIMIT = { limit: 60, windowSeconds: 60 };
const PIN_ATTEMPTS = 3;
/** Three lockouts a day at one cafe; after that only the counter can redeem. */
const PIN_DAY_LIMIT = { limit: 9, windowSeconds: 86_400 };
const PIN_LOCK_MS = 5 * 60 * 1000;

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
    .select({ id: games.id, name: games.name, description: games.description, rewardTitle: tenantGames.rewardTitle })
    .from(tenantGames)
    .innerJoin(games, eq(games.id, tenantGames.gameId))
    .where(and(eq(tenantGames.tenantId, tenantId), eq(tenantGames.isEnabled, true), eq(games.isActive, true)))
    .orderBy(tenantGames.displayOrder, games.createdAt);
  return rows.filter((row) => GAME_RULES[row.id] !== undefined);
}

/** Plan payment is not enforced yet: billing (API-23) does not exist, so no cafe could ever be paid. */
async function openCafe(db: Conn, slug: string): Promise<Tenant> {
  const cafe = await cafeBySlug(db, slug);
  if (cafe.status !== 'ACTIVE' || cafe.emailVerifiedAt === null || (await offeredGames(db, cafe.id)).length === 0) {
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

  const ipHash = await sha256Hex(`${c.env.PHONE_HMAC_PEPPER}:${clientIp(c)}`);
  const userAgent = (c.req.header('User-Agent') ?? '').slice(0, 300);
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
      ipHash,
      userAgent,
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

  app.get('/auth/session', async (c) => {
    const playerId = await deps.openDb(c.env)((db) => findPlayerId(c, db));
    return c.json({ signedIn: playerId !== null });
  });

  app.post('/auth/logout', async (c) => {
    await deps.openDb(c.env)((db) => endPlayerSession(c, db));
    return c.json({ ok: true });
  });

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

  app.get('/tenants/:slug', async (c) => {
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
      const playerId = await findPlayerId(c, db);
      let visitor: CafePage['visitor'] = 'SIGNED_OUT';
      let voucher: CafePage['voucher'] = null;
      if (playerId !== null) {
        const [known] = await db
          .select()
          .from(tenantPlayers)
          .where(and(eq(tenantPlayers.tenantId, cafe.id), eq(tenantPlayers.playerId, playerId)));
        visitor = known ? 'READY' : 'NEEDS_CONSENT';
        const [latest] = await db
          .select()
          .from(vouchers)
          .where(
            and(eq(vouchers.tenantId, cafe.id), eq(vouchers.playerId, playerId), gte(vouchers.createdAt, startOfIndiaDay(now))),
          )
          .orderBy(desc(vouchers.createdAt))
          .limit(1);
        const row = latest ? await settle(db, latest, now) : null;
        if (row && (row.status === 'ACTIVE' || row.status === 'PIN_LOCKED')) voucher = toVoucher(row, cafe.name);
      }
      return {
        slug: cafe.slug,
        name: cafe.name,
        ...branding(cafe),
        imagePath: null,
        isOpen: cafe.status === 'ACTIVE' && cafe.emailVerifiedAt !== null && offered.length > 0,
        games: offered,
        highScoreToday: await highScoreToday(db, cafe.id, now),
        visitor,
        voucher,
      };
    });
    return c.json(page);
  });

  app.post('/auth/send-otp', async (c) => {
    const input = await body(c, sendOtpRequestSchema);
    await limit(deps, c.env, `otp:ip:${clientIp(c)}`, [IP_LIMIT]);
    if (!(await createProviders(c.env).turnstile.verify(input.turnstileToken, clientIp(c)))) {
      throw new AppError('TURNSTILE_FAILED', 'We could not check your browser. Reload and try again.');
    }
    const hmac = await phoneHmac(c.env.PHONE_HMAC_PEPPER, input.phone);
    await limit(deps, c.env, `otp:phone:${hmac}`, PHONE_LIMITS);
    await deps.openDb(c.env)(async (db) => {
      const cafe = await openCafe(db, input.slug);
      await sendOtp(db, c.env, cafe.id, input.phone, hmac);
    });
    return c.json({ ok: true });
  });

  app.post('/auth/verify-otp', async (c) => {
    const input = await body(c, verifyOtpRequestSchema);
    await limit(deps, c.env, `otp-verify:ip:${clientIp(c)}`, [VERIFY_LIMIT]);
    const hmac = await phoneHmac(c.env.PHONE_HMAC_PEPPER, input.phone);
    const sealed = await encrypt(parseKeyRing(c.env.ENCRYPTION_KEYS), input.phone);
    await deps.openDb(c.env)(async (db) => {
      const cafe = await openCafe(db, input.slug);
      await checkOtp(db, c.env, cafe.id, hmac, input.code);
      await db.transaction(async (tx) => {
        const [player] = await tx
          .insert(players)
          .values({ phoneHmac: hmac, phoneEncryptedAes256: sealed.value, encryptionKeyVersion: sealed.keyVersion })
          .onConflictDoUpdate({
            target: players.phoneHmac,
            set: { phoneEncryptedAes256: sealed.value, encryptionKeyVersion: sealed.keyVersion },
          })
          .returning({ id: players.id });
        if (!player) throw new Error('player not created');
        await recordConsent(c, tx, cafe.id, player.id, input.consent);
        await startPlayerSession(c, tx, player.id);
      });
    });
    return c.json({ ok: true });
  });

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
      return toVoucher(found.row, found.cafe.name);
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

      if (!safeEqual(await staffPinHash(c.env.STAFF_PIN_PEPPER, cafe.id, pin), cafe.staffPinHash)) {
        if (counted.attempts < PIN_ATTEMPTS) throw new AppError('PIN_INCORRECT', 'That PIN is not right');
        await db
          .update(vouchers)
          .set({ status: 'PIN_LOCKED', pinLockedUntil: new Date(now.getTime() + PIN_LOCK_MS), pinFailedAttempts: 0 })
          .where(stillActive);
        throw locked;
      }
      const [done] = await db
        .update(vouchers)
        .set({ status: 'REDEEMED', redeemedAt: now, redeemedByMode: 'PIN' })
        .where(stillActive)
        .returning();
      if (!done) throw new AppError('VOUCHER_REDEEMED', 'This voucher was already used');
      return toVoucher(done, cafe.name);
    });
    return c.json(voucher);
  });

  return app;
}
