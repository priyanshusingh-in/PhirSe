import {
  DEFAULT_DAILY_REWARD_LIMIT,
  DEFAULT_VOUCHER_VALID_DAYS,
  DEFAULT_PLAYS_PER_PLAYER,
  DEFAULT_WINS_PER_PLAYER,
  CAFE_IMAGE_MAX_BYTES,
  GAME_RULES,
  analyticsQuerySchema,
  billingQuoteRequestSchema,
  forgotPasswordRequestSchema,
  ownerCafePatchSchema,
  ownerGamePatchSchema,
  ownerLoginRequestSchema,
  ownerRegisterRequestSchema,
  redeemCodeRequestSchema,
  resetPasswordRequestSchema,
  subscribeRequestSchema,
  verifyEmailRequestSchema,
  verifyPaymentRequestSchema,
  type CounterToday,
  type OwnerCafe,
  type OwnerGame,
} from '@phirse/shared';
import { and, count, eq, gt, gte, isNull, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { analytics } from '../analytics';
import { billingSummary, quoteBilling, subscribe, verifyPayment } from '../billing';
import { branding, planState, type Tenant } from '../cafe';
import { sha256Hex, staffPinHash } from '../crypto';
import type { Conn } from '../db/client';
import { cities, emailTokens, games, ownerSessions, tenantGames, tenants, vouchers } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { imagePath, imageType, objectKey } from '../images';
import { body, clientIp, limit, randomToken } from '../http';
import { hashPassword, verifyPassword } from '../admin/passwords.ts';
import { assertEmailReady, createProviders } from '../providers';
import { startOfIndiaDay } from '../time';
import { endOwnerSession, requireOwner, startOwnerSession, type OwnerVars } from './session';

const AUTH_LIMIT = { limit: 10, windowSeconds: 900 };
/** High, so that someone else's tries from other addresses do not lock an owner out. */
const EMAIL_LIMIT = { limit: 50, windowSeconds: 3600 };
const IP_LIMIT = { limit: 20, windowSeconds: 900 };
const CODE_LIMIT = { limit: 60, windowSeconds: 900 };
const PAY_LIMIT = { limit: 10, windowSeconds: 900 };
/** Coupon codes are guessed by trying them, so quotes are limited too. */
const QUOTE_LIMIT = { limit: 30, windowSeconds: 900 };
const PHOTO_LIMIT = { limit: 20, windowSeconds: 3600 };
/** Verify and reset emails share one budget a day; the rest of the day's mail allowance is kept for the campaigns. */
export const OWNER_MAIL_DAY = { limit: 15, windowSeconds: 86_400 };
/** Held back for password resets, so sign-ups cannot use up account recovery. Together with the above: 20 a day. */
const RESET_MAIL_DAY = { limit: 5, windowSeconds: 86_400 };
/** One network address may take only part of the reset share. */
const RESET_PER_IP_DAY = { limit: 2, windowSeconds: 86_400 };
/** A short wait between tries, and never more than 3 of the day's 5, so one cafe cannot use up everyone's recovery. */
const RESET_PER_CAFE = [
  { limit: 2, windowSeconds: 1800 },
  { limit: 3, windowSeconds: 86_400 },
];
/** Account emails one address may cause in a day. */
const MAIL_IP_DAY = { limit: 5, windowSeconds: 86_400 };
const VERIFY_HOURS = 24;
const RESET_MINUTES = 30;

async function limitAuth(deps: AppDeps, env: Env, action: string, email: string, ip: string): Promise<void> {
  // The address first: a refused address must not use up an email's allowance.
  await limit(deps, env, `owner-auth:ip:${ip}`, [IP_LIMIT]);
  await limit(deps, env, `owner-auth:${action}:${email}:${ip}`, [AUTH_LIMIT]);
  await limit(deps, env, `owner-auth:${action}:${email}`, [EMAIL_LIMIT]);
}

function toCafe(tenant: Tenant): OwnerCafe {
  return {
    slug: tenant.slug,
    name: tenant.name,
    ownerEmail: tenant.ownerEmail,
    emailVerified: tenant.emailVerifiedAt !== null,
    status: tenant.status as OwnerCafe['status'],
    plan: {
      state: planState(tenant.planPaidUntil, new Date()),
      paidUntil: tenant.planPaidUntil,
    },
    ...branding(tenant),
    hasStaffPin: tenant.staffPinHash !== null,
    cityId: tenant.cityId,
    area: tenant.area,
    address: tenant.address,
    imagePath: imagePath(tenant.imageKey),
    isListed: tenant.isListed,
  };
}

/** After a reset, no other reset link works. Asking for a link retires nothing: anyone can ask. */
async function retireResetLinks(db: Conn, tenantId: string): Promise<void> {
  await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(emailTokens.tenantId, tenantId), eq(emailTokens.purpose, 'RESET'), isNull(emailTokens.usedAt)));
}

/** Writes the link and mails it. Callers run this in a transaction, so a failed send leaves no link and no new account. */
/** The owner-mail budget is spent across all cafes; callers check it before sending. */
function mailPaused(retryAfterSeconds?: number): AppError {
  return new AppError('RATE_LIMITED', 'Account emails are paused for today. Try again tomorrow.', retryAfterSeconds);
}

/** Sends a fresh verification link, inside the owner-mail budget. */
export async function resendVerification(deps: AppDeps, env: Env, db: Conn, tenant: Tenant): Promise<void> {
  if (tenant.emailVerifiedAt !== null) throw new AppError('CONFLICT', 'Your email is already confirmed');
  const budget = await deps.hit(env, 'owner-mail:all', [OWNER_MAIL_DAY]);
  if (!budget.allowed) throw mailPaused(budget.retryAfterSeconds);
  await sendLink(db, env, tenant, 'VERIFY');
}

export async function sendLink(db: Conn, env: Env, tenant: Tenant, purpose: 'VERIFY' | 'RESET'): Promise<void> {
  assertEmailReady(env);
  const token = randomToken();
  const lifetimeMs = purpose === 'VERIFY' ? VERIFY_HOURS * 3_600_000 : RESET_MINUTES * 60_000;
  await db.insert(emailTokens).values({
    tenantId: tenant.id,
    purpose,
    tokenHash: await sha256Hex(token),
    expiresAt: new Date(Date.now() + lifetimeMs),
  });
  const [path, subject, text] =
    purpose === 'VERIFY'
      ? [
          'verify-email',
          'Confirm your email',
          `Confirm your email to open your cafe to players. The link works for ${String(VERIFY_HOURS)} hours. If you did not sign up for PhirSe, ignore this email.`,
        ]
      : [
          'reset-password',
          'Reset your password',
          `Reset your password with this link. It works for ${String(RESET_MINUTES)} minutes. If you did not ask for this, ignore this email; your password stays the same.`,
        ];
  // The token sits in the fragment, so it stays out of server logs.
  try {
    await createProviders(env).email.send(tenant.ownerEmail, subject, `${text}\n\n${env.DASHBOARD_ORIGIN}/${path}#token=${token}`);
  } catch {
    throw new AppError('MESSAGE_NOT_SENT', 'The email could not be sent. Try again in a few minutes.');
  }
}

/** Spend an emailed token once. Returns the tenant it was issued to. */
async function useToken(db: Conn, token: string, purpose: 'VERIFY' | 'RESET'): Promise<string> {
  const now = new Date();
  const [row] = await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(emailTokens.tokenHash, await sha256Hex(token)),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, now),
      ),
    )
    .returning({ tenantId: emailTokens.tenantId });
  if (!row) throw new AppError('LINK_INVALID', 'This link has expired or was already used');
  return row.tenantId;
}

async function ownerGames(db: Conn, tenantId: string): Promise<OwnerGame[]> {
  const rows = await db
    .select({ game: games, own: tenantGames })
    .from(games)
    .leftJoin(tenantGames, and(eq(tenantGames.gameId, games.id), eq(tenantGames.tenantId, tenantId)))
    .where(eq(games.isActive, true))
    .orderBy(games.createdAt);
  // A catalog game without rules has no module in the player app, so no cafe can offer it yet.
  return rows
    .filter(({ game }) => GAME_RULES[game.id] !== undefined)
    .map(({ game, own }) => ({
      id: game.id,
      name: game.name,
      description: game.description,
      isEnabled: own?.isEnabled ?? false,
      rewardTitle: own?.rewardTitle ?? '',
      consolationText: own?.consolationText ?? null,
      dailyRedemptionLimit: own?.dailyRedemptionLimit ?? DEFAULT_DAILY_REWARD_LIMIT,
      maxWinsPerPlayerPerDay: own?.maxWinsPerPlayerPerDay ?? DEFAULT_WINS_PER_PLAYER,
      maxPlaysPerPlayerPerDay: own?.maxPlaysPerPlayerPerDay ?? DEFAULT_PLAYS_PER_PLAYER,
      voucherValidDays: own?.voucherValidDays ?? DEFAULT_VOUCHER_VALID_DAYS,
      config: (own?.configJson ?? game.defaultConfigJson) as Record<string, unknown>,
    }));
}

async function counterToday(db: Conn, tenantId: string): Promise<CounterToday> {
  const since = startOfIndiaDay(new Date());
  const [won] = await db
    .select({ n: count() })
    .from(vouchers)
    .where(and(eq(vouchers.tenantId, tenantId), gte(vouchers.createdAt, since)));
  const [redeemed] = await db
    .select({ n: count() })
    .from(vouchers)
    .where(and(eq(vouchers.tenantId, tenantId), gte(vouchers.redeemedAt, since)));
  const enabled = (await ownerGames(db, tenantId)).filter((game) => game.isEnabled);
  return {
    won: won?.n ?? 0,
    redeemed: redeemed?.n ?? 0,
    dailyLimit: enabled.reduce((sum, game) => sum + game.dailyRedemptionLimit, 0),
  };
}

export function ownerRoutes(deps: AppDeps) {
  const app = new Hono<OwnerVars>();
  const owner = requireOwner(deps);

  app.post('/auth/register', async (c) => {
    const input = await body(c, ownerRegisterRequestSchema);
    await limitAuth(deps, c.env, 'register', input.email, clientIp(c));
    await limit(deps, c.env, `mail-ip:${clientIp(c)}`, [MAIL_IP_DAY]);
    // Checked before the insert, so a spent budget answers the same way for a taken email and a new one.
    const budget = await deps.hit(c.env, 'owner-mail:all', [OWNER_MAIL_DAY]);
    if (!budget.allowed) throw mailPaused(budget.retryAfterSeconds);
    const cafe = await deps.openDb(c.env)(async (db) => {
      // The account and its verification link are written together, or not at all: a failed send leaves no account to clash with.
      const tenant = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(tenants)
          .values({
            name: input.cafeName,
            slug: input.slug,
            ownerEmail: input.email,
            passwordHash: await hashPassword(tx, c.env.PASSWORD_PEPPER, input.password),
          })
          .onConflictDoNothing()
          .returning();
        if (!created) throw new AppError('CONFLICT', 'That email or cafe address is already taken');
        await sendLink(tx, c.env, created, 'VERIFY');
        return created;
      });
      await startOwnerSession(c, db, tenant.id);
      return toCafe(tenant);
    });
    return c.json(cafe, 201);
  });

  app.post('/auth/login', async (c) => {
    const input = await body(c, ownerLoginRequestSchema);
    await limitAuth(deps, c.env, 'login', input.email, clientIp(c));
    const cafe = await deps.openDb(c.env)(async (db) => {
      const [tenant] = await db.select().from(tenants).where(eq(tenants.ownerEmail, input.email)).limit(1);
      let ok = false;
      // Hash even for an unknown email, so both answers take the same time.
      if (tenant) ok = await verifyPassword(db, c.env.PASSWORD_PEPPER, input.password, tenant.passwordHash);
      else await hashPassword(db, c.env.PASSWORD_PEPPER, input.password);
      if (!tenant || !ok) throw new AppError('INVALID_CREDENTIALS', 'Email or password is wrong');
      await startOwnerSession(c, db, tenant.id);
      return toCafe(tenant);
    });
    return c.json(cafe);
  });

  app.post('/auth/logout', async (c) => {
    await deps.openDb(c.env)((db) => endOwnerSession(c, db));
    return c.json({ ok: true });
  });

  app.post('/auth/verify-email', async (c) => {
    const input = await body(c, verifyEmailRequestSchema);
    await limit(deps, c.env, `owner-link:ip:${clientIp(c)}`, [IP_LIMIT]);
    await deps.openDb(c.env)(async (db) => {
      const tenantId = await useToken(db, input.token, 'VERIFY');
      await db.update(tenants).set({ emailVerifiedAt: new Date() }).where(eq(tenants.id, tenantId));
    });
    return c.json({ ok: true });
  });

  // Signed in, so the answer reveals nothing about other accounts. Sends the link again inside the owner-mail budget.
  app.post('/auth/resend-verification', owner, async (c) => {
    const tenant = c.get('tenant');
    await limit(deps, c.env, `mail-ip:${clientIp(c)}`, [MAIL_IP_DAY]);
    await deps.openDb(c.env)((db) => db.transaction((tx) => resendVerification(deps, c.env, tx, tenant)));
    return c.json({ ok: true });
  });

  app.post('/auth/forgot-password', async (c) => {
    const input = await body(c, forgotPasswordRequestSchema);
    await limitAuth(deps, c.env, 'forgot-password', input.email, clientIp(c));
    await limit(deps, c.env, `mail-ip:${clientIp(c)}`, [MAIL_IP_DAY]);
    const fromAddress = await deps.hit(c.env, `reset-ip:${clientIp(c)}`, [RESET_PER_IP_DAY]);
    await deps.openDb(c.env)((db) =>
      // The row stays locked until the link is written, so an admin's email change cannot slip in between.
      db.transaction(async (tx) => {
        const [tenant] = await tx.select().from(tenants).where(eq(tenants.ownerEmail, input.email)).limit(1).for('update');
        // A spent budget skips the mail silently, so the answer never shows whether the email has an account.
        if (!tenant || !fromAddress.allowed) return;
        if (!(await deps.hit(c.env, `reset-cafe:${tenant.id}`, RESET_PER_CAFE)).allowed) return;
        if (!(await deps.hit(c.env, 'owner-mail:reset', [RESET_MAIL_DAY])).allowed) {
          console.warn('password reset mail budget spent for today');
          return;
        }
        await sendLink(tx, c.env, tenant, 'RESET');
      }),
    );
    // The same answer whether or not the email exists.
    return c.json({ ok: true });
  });

  app.post('/auth/reset-password', async (c) => {
    const input = await body(c, resetPasswordRequestSchema);
    await limit(deps, c.env, `owner-link:ip:${clientIp(c)}`, [IP_LIMIT]);
    await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const tenantId = await useToken(tx, input.token, 'RESET');
        // The link arrived in the mailbox, so the address is confirmed too.
        await tx.update(tenants).set({ emailVerifiedAt: sql`coalesce(${tenants.emailVerifiedAt}, now())` }).where(eq(tenants.id, tenantId));
        await retireResetLinks(tx, tenantId);
        const passwordHash = await hashPassword(tx, c.env.PASSWORD_PEPPER, input.password);
        await tx.update(tenants).set({ passwordHash }).where(eq(tenants.id, tenantId));
        await tx.delete(ownerSessions).where(eq(ownerSessions.tenantId, tenantId));
      }),
    );
    return c.json({ ok: true });
  });

  app.get('/analytics', owner, async (c) => {
    const query = analyticsQuerySchema.safeParse(c.req.query());
    if (!query.success) throw new AppError('VALIDATION_ERROR', 'Choose 1, 7 or 30 days');
    return c.json(await deps.openDb(c.env)((db) => analytics(db, c.get('tenant').id, query.data.days, new Date())));
  });

  app.get('/billing', owner, async (c) =>
    c.json(await deps.openDb(c.env)((db) => billingSummary(db, c.get('tenant'), new Date()))),
  );

  app.post('/billing/quote', owner, async (c) => {
    const { couponCode } = await body(c, billingQuoteRequestSchema);
    const tenant = c.get('tenant');
    await limit(deps, c.env, `quote:${tenant.id}`, [QUOTE_LIMIT]);
    return c.json(await deps.openDb(c.env)((db) => quoteBilling(db, tenant, couponCode, new Date())));
  });

  app.post('/billing/subscribe', owner, async (c) => {
    const input = await body(c, subscribeRequestSchema);
    const tenant = c.get('tenant');
    await limit(deps, c.env, `pay:${tenant.id}`, [PAY_LIMIT]);
    return c.json(await deps.openDb(c.env)((db) => subscribe(db, c.env, tenant, input, new Date())));
  });

  app.post('/billing/verify', owner, async (c) => {
    const input = await body(c, verifyPaymentRequestSchema);
    const tenant = c.get('tenant');
    await limit(deps, c.env, `verify:${tenant.id}`, [PAY_LIMIT]);
    return c.json(await deps.openDb(c.env)((db) => verifyPayment(db, c.env, tenant.id, input)));
  });

  app.get('/tenant', owner, (c) => c.json(toCafe(c.get('tenant'))));

  app.patch('/tenant', owner, async (c) => {
    const patch = await body(c, ownerCafePatchSchema);
    const current = c.get('tenant');
    const cafe = await deps.openDb(c.env)(async (db) => {
      // A city that was turned off stays with the cafes that have it, but no other cafe can pick it.
      if (typeof patch.cityId === 'string' && patch.cityId !== current.cityId) {
        const [city] = await db
          .select()
          .from(cities)
          .where(and(eq(cities.id, patch.cityId), eq(cities.isActive, true)))
          .limit(1);
        if (!city) throw new AppError('VALIDATION_ERROR', 'Unknown city');
      }
      const set: Partial<typeof tenants.$inferInsert> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.accent !== undefined || patch.language !== undefined || patch.flavour !== undefined) {
        const now = branding(current);
        set.brandingJson = { accent: patch.accent ?? now.accent, language: patch.language ?? now.language, flavour: patch.flavour ?? now.flavour };
      }
      if (patch.staffPin !== undefined) {
        set.staffPinHash = await staffPinHash(c.env.STAFF_PIN_PEPPER, current.id, patch.staffPin);
      }
      if (patch.cityId !== undefined) set.cityId = patch.cityId;
      if (patch.area !== undefined) set.area = patch.area;
      if (patch.address !== undefined) set.address = patch.address;
      if (patch.isListed !== undefined) set.isListed = patch.isListed;
      const [tenant] = await db.update(tenants).set(set).where(eq(tenants.id, current.id)).returning();
      if (!tenant) throw new AppError('NOT_FOUND', 'Cafe not found');
      return toCafe(tenant);
    });
    return c.json(cafe);
  });

  // Counts the bytes as they arrive, so an upload without a declared length cannot fill the memory.
  const photoSize = bodyLimit({
    maxSize: CAFE_IMAGE_MAX_BYTES,
    onError: () => {
      throw new AppError('VALIDATION_ERROR', 'The photo is larger than 300 KB');
    },
  });

  app.put('/tenant/image', owner, photoSize, async (c) => {
    const current = c.get('tenant');
    await limit(deps, c.env, `photo:${current.id}`, [PHOTO_LIMIT]);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const contentType = imageType(bytes);
    const key = objectKey(crypto.randomUUID());
    await c.env.IMAGES.put(key, bytes, { httpMetadata: { contentType } });
    const tenant = await deps.openDb(c.env)(async (db) => {
      const [row] = await db.update(tenants).set({ imageKey: key }).where(eq(tenants.id, current.id)).returning();
      if (!row) throw new AppError('NOT_FOUND', 'Cafe not found');
      return row;
    });
    if (current.imageKey !== null) await c.env.IMAGES.delete(current.imageKey);
    return c.json(toCafe(tenant));
  });

  app.get('/cities', owner, async (c) => {
    const current = c.get('tenant').cityId;
    const list = await deps.openDb(c.env)((db) =>
      db
        .select({ id: cities.id, name: cities.name })
        .from(cities)
        .where(current === null ? eq(cities.isActive, true) : or(eq(cities.isActive, true), eq(cities.id, current)))
        .orderBy(cities.name),
    );
    return c.json({ cities: list });
  });

  app.get('/games', owner, async (c) => {
    const list = await deps.openDb(c.env)((db) => ownerGames(db, c.get('tenant').id));
    return c.json({ games: list });
  });

  app.patch('/games/:gameId', owner, async (c) => {
    const patch = await body(c, ownerGamePatchSchema);
    const gameId = c.req.param('gameId');
    const tenantId = c.get('tenant').id;
    const game = await deps.openDb(c.env)(async (db) => {
      const current = (await ownerGames(db, tenantId)).find((item) => item.id === gameId);
      const rules = GAME_RULES[gameId];
      if (!current || !rules) throw new AppError('NOT_FOUND', 'Game not found');
      const config = rules.configSchema.safeParse(patch.config ?? current.config);
      if (!config.success) throw new AppError('VALIDATION_ERROR', 'These game settings are not valid');
      const next = {
        isEnabled: patch.isEnabled ?? current.isEnabled,
        rewardTitle: patch.rewardTitle ?? current.rewardTitle,
        consolationText: patch.consolationText === undefined ? current.consolationText : patch.consolationText,
        dailyRedemptionLimit: patch.dailyRedemptionLimit ?? current.dailyRedemptionLimit,
        maxWinsPerPlayerPerDay: patch.maxWinsPerPlayerPerDay ?? current.maxWinsPerPlayerPerDay,
        maxPlaysPerPlayerPerDay: patch.maxPlaysPerPlayerPerDay ?? current.maxPlaysPerPlayerPerDay,
        voucherValidDays: patch.voucherValidDays ?? current.voucherValidDays,
        configJson: config.data,
        updatedAt: sql`now()`,
      };
      if (next.isEnabled && next.rewardTitle === '') {
        throw new AppError('VALIDATION_ERROR', 'Name the reward before turning the game on');
      }
      await db
        .insert(tenantGames)
        .values({ tenantId, gameId, ...next })
        .onConflictDoUpdate({ target: [tenantGames.tenantId, tenantGames.gameId], set: next });
      return (await ownerGames(db, tenantId)).find((item) => item.id === gameId);
    });
    return c.json(game);
  });

  app.get('/vouchers/today', owner, async (c) =>
    c.json(await deps.openDb(c.env)((db) => counterToday(db, c.get('tenant').id))),
  );

  app.post('/vouchers/redeem-code', owner, async (c) => {
    const { code } = await body(c, redeemCodeRequestSchema);
    const tenantId = c.get('tenant').id;
    await limit(deps, c.env, `redeem-code:${tenantId}`, [CODE_LIMIT]);
    const result = await deps.openDb(c.env)(async (db) => {
      const now = new Date();
      // One statement decides it, so a code can be redeemed only once. A PIN lock does not stop the owner.
      const [done] = await db
        .update(vouchers)
        .set({ status: 'REDEEMED', redeemedAt: now, redeemedByMode: 'DASHBOARD', pinLockedUntil: null })
        .where(
          and(
            eq(vouchers.code, code),
            eq(vouchers.tenantId, tenantId),
            sql`${vouchers.status} in ('ACTIVE', 'PIN_LOCKED')`,
            gt(vouchers.expiresAt, now),
          ),
        )
        .returning({ rewardTitle: vouchers.rewardTitle });
      if (!done) {
        const [voucher] = await db
          .select({ status: vouchers.status })
          .from(vouchers)
          .where(and(eq(vouchers.code, code), eq(vouchers.tenantId, tenantId)))
          .limit(1);
        if (!voucher) throw new AppError('NOT_FOUND', 'No voucher has this code at your cafe');
        if (voucher.status === 'REDEEMED') throw new AppError('VOUCHER_REDEEMED', 'This voucher was already used');
        throw new AppError('VOUCHER_EXPIRED', 'This voucher has expired');
      }
      return { rewardTitle: done.rewardTitle, redeemedAt: now.toISOString(), today: await counterToday(db, tenantId) };
    });
    return c.json(result);
  });

  return app;
}
