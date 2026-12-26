import type {
  AdminOverview,
  AdminPlatformConfig,
  AdminPlatformConfigPatch,
  Coupon,
  CouponCreate,
  PricingInput,
  PricingVersion,
} from '@phirse/shared';
import { and, asc, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Conn, Db } from '../db/client';
import {
  couponRedemptions,
  coupons,
  gameSessions,
  paymentOrders,
  platformConfig,
  platformPricing,
  platformSecrets,
  players,
  tenants,
  vouchers,
} from '../db/schema';
import { AppError } from '../errors';
import { newestPricingFirst } from '../pricing';
import { writeAudit } from './audit.ts';

const CONFIG_NOT_FOUND = 'Platform config is not set up; run the seed';
const CONFIG_TARGET = 'platform_config';
/** Every free-text column the patch may change. The on or off switch is handled on its own. */
const TEXT_FIELDS = [
  'playerComingSoonHeadline',
  'playerComingSoonSubtext',
  'partnerComingSoonHeadline',
  'partnerComingSoonSubtext',
  'supportEmail',
  'grievanceName',
  'grievanceEmail',
] as const;
type TextField = (typeof TEXT_FIELDS)[number];

function toConfig(row: typeof platformConfig.$inferSelect): AdminPlatformConfig {
  return {
    isPlatformLive: row.isPlatformLive,
    playerComingSoonHeadline: row.playerComingSoonHeadline,
    playerComingSoonSubtext: row.playerComingSoonSubtext,
    partnerComingSoonHeadline: row.partnerComingSoonHeadline,
    partnerComingSoonSubtext: row.partnerComingSoonSubtext,
    supportEmail: row.supportEmail,
    grievanceName: row.grievanceName,
    grievanceEmail: row.grievanceEmail,
    updatedAt: row.updatedAt.toISOString(),
    updatedByAdminId: row.updatedByAdminId,
  };
}

function toPricingVersion(row: typeof platformPricing.$inferSelect): PricingVersion {
  return {
    id: row.id,
    planPaise: row.planPaise,
    configuredByAdminId: row.configuredByAdminId,
    activeFrom: row.activeFrom.toISOString(),
  };
}

/** The singleton platform config row. Throws NOT_FOUND when the seed never ran. */
export async function getPlatformConfig(db: Db): Promise<AdminPlatformConfig> {
  const rows = await db.select().from(platformConfig).limit(1);
  const row = rows[0];
  if (!row) throw new AppError('NOT_FOUND', CONFIG_NOT_FOUND);
  return toConfig(row);
}

/**
 * Patch the platform config in one transaction. A no-op patch writes nothing (no audit row,
 * `updated_at` unchanged). Switching live on requires a pricing row and is refused as a whole
 * (text changes in the same request are refused too) with 409 PRICING_NOT_CONFIGURED.
 */
export async function updatePlatformConfig(
  db: Db,
  adminId: string,
  patch: AdminPlatformConfigPatch,
): Promise<AdminPlatformConfig> {
  return db.transaction(async (tx) => {
    const locked = await tx.select().from(platformConfig).for('update').limit(1);
    const current = locked[0];
    if (!current) throw new AppError('NOT_FOUND', CONFIG_NOT_FOUND);

    const changes: Partial<Record<TextField, { from: string; to: string }>> = {};
    const set: Partial<Record<TextField, string> & { isPlatformLive: boolean; updatedByAdminId: string; updatedAt: Date }> = {};

    for (const field of TEXT_FIELDS) {
      const next = patch[field];
      if (next !== undefined && next !== current[field]) {
        changes[field] = { from: current[field], to: next };
        set[field] = next;
      }
    }

    const enabling = patch.isPlatformLive === true && !current.isPlatformLive;
    const disabling = patch.isPlatformLive === false && current.isPlatformLive;
    const switchChanged = enabling || disabling;
    if (switchChanged && patch.isPlatformLive !== undefined) set.isPlatformLive = patch.isPlatformLive;

    if (Object.keys(changes).length === 0 && !switchChanged) return toConfig(current);

    // Hard Activation Guard (spec 8.1): no going live without a pricing version.
    if (enabling) {
      const pricing = await tx
        .select({ id: platformPricing.id })
        .from(platformPricing)
        .orderBy(...newestPricingFirst())
        .limit(1);
      if (pricing.length === 0) throw new AppError('PRICING_NOT_CONFIGURED', 'Set pricing before going live');
    }

    set.updatedByAdminId = adminId;
    set.updatedAt = new Date();
    const updated = await tx.update(platformConfig).set(set).where(eq(platformConfig.id, 1)).returning();
    const row = updated[0];
    if (!row) throw new AppError('NOT_FOUND', CONFIG_NOT_FOUND);

    const changedFields = Object.keys(changes);
    if (changedFields.length > 0) {
      await writeAudit(tx, adminId, 'PLATFORM_CONFIG_UPDATED', { targetId: CONFIG_TARGET, payload: { changes } });
    }
    if (enabling) await writeAudit(tx, adminId, 'PLATFORM_LIVE_ENABLED', { targetId: CONFIG_TARGET, payload: {} });
    if (disabling) await writeAudit(tx, adminId, 'PLATFORM_LIVE_DISABLED', { targetId: CONFIG_TARGET, payload: {} });

    return toConfig(row);
  });
}

/** The newest 50 pricing versions, newest first. Rows are never updated or deleted. */
export async function listPricing(db: Db): Promise<PricingVersion[]> {
  const rows = await db.select().from(platformPricing).orderBy(...newestPricingFirst()).limit(50);
  return rows.map(toPricingVersion);
}

/** Insert a new pricing version and audit it, in one transaction. `active_from` stays the default (now). */
export async function addPricing(db: Db, adminId: string, input: PricingInput): Promise<PricingVersion> {
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(platformPricing)
      .values({ planPaise: input.planPaise, configuredByAdminId: adminId })
      .returning();
    const row = inserted[0];
    if (!row) throw new AppError('INTERNAL_ERROR', 'Something went wrong');
    await writeAudit(tx, adminId, 'PLATFORM_PRICING_SET', {
      targetId: row.id,
      payload: { planPaise: row.planPaise },
    });
    return toPricingVersion(row);
  });
}

function toCoupon(row: typeof coupons.$inferSelect, usedCount: number, reservedCount: number): Coupon {
  return {
    id: row.id,
    code: row.code,
    percentOff: row.percentOff,
    startsOn: row.startsOn,
    expiresOn: row.expiresOn,
    maxUses: row.maxUses,
    usedCount,
    reservedCount,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Every coupon, newest first. `usedCount` counts the cafes that have used it; `reservedCount` counts the unpaid orders
 * that hold a use until they are paid.
 */
export async function listCoupons(db: Db): Promise<Coupon[]> {
  const rows = await db
    .select({ coupon: coupons, usedCount: count(couponRedemptions.id) })
    .from(coupons)
    .leftJoin(couponRedemptions, eq(couponRedemptions.couponId, coupons.id))
    .groupBy(coupons.id)
    .orderBy(desc(coupons.createdAt), desc(coupons.id));
  const reservedRows = await db
    .select({ couponId: paymentOrders.couponId, n: count() })
    .from(paymentOrders)
    .where(and(eq(paymentOrders.status, 'CREATED'), isNotNull(paymentOrders.couponId)))
    .groupBy(paymentOrders.couponId);
  const reserved = new Map(reservedRows.map((r) => [r.couponId, r.n]));
  return rows.map((row) => toCoupon(row.coupon, row.usedCount, reserved.get(row.coupon.id) ?? 0));
}

/** Insert a coupon and audit it. A code already in use is a clean 409, not a database error. */
export async function createCoupon(db: Db, adminId: string, input: CouponCreate): Promise<Coupon> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(coupons)
      .values({
        code: input.code,
        percentOff: input.percentOff,
        startsOn: input.startsOn,
        expiresOn: input.expiresOn,
        maxUses: input.maxUses,
        createdByAdminId: adminId,
      })
      .onConflictDoNothing({ target: coupons.code })
      .returning();
    if (!row) throw new AppError('CONFLICT', 'That coupon code is already in use');
    await writeAudit(tx, adminId, 'COUPON_CREATED', {
      targetId: row.id,
      payload: { code: row.code, percentOff: row.percentOff, startsOn: row.startsOn, expiresOn: row.expiresOn, maxUses: row.maxUses },
    });
    return toCoupon(row, 0, 0);
  });
}

async function redemptionCount(db: Conn, couponId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(couponRedemptions).where(eq(couponRedemptions.couponId, couponId));
  return row?.n ?? 0;
}

async function reservedCount(db: Conn, couponId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(paymentOrders)
    .where(and(eq(paymentOrders.couponId, couponId), eq(paymentOrders.status, 'CREATED')));
  return row?.n ?? 0;
}

/** Switch a coupon off. A coupon that is already off is returned as it is, with no audit row: nothing changed. */
export async function switchOffCoupon(db: Db, adminId: string, id: string): Promise<Coupon> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(coupons).where(eq(coupons.id, id)).for('update');
    if (!current) throw new AppError('NOT_FOUND', 'Coupon not found');
    const uses = await redemptionCount(tx, id);
    const reserved = await reservedCount(tx, id);
    if (!current.isActive) return toCoupon(current, uses, reserved);
    const [row] = await tx.update(coupons).set({ isActive: false }).where(eq(coupons.id, id)).returning();
    if (!row) throw new AppError('NOT_FOUND', 'Coupon not found');
    await writeAudit(tx, adminId, 'COUPON_SWITCHED_OFF', { targetId: id, payload: { code: row.code } });
    return toCoupon(row, uses, reserved);
  });
}

/** Readiness checklist and KPI counts. A missing config row counts as not live. */
export async function getOverview(db: Db): Promise<AdminOverview> {
  const [configRows, pricingRows, secretRows, activeTenants, suspendedTenants, playerCount, completedSessions, issuedVouchers, redeemedVouchers] =
    await Promise.all([
      db.select({ isPlatformLive: platformConfig.isPlatformLive }).from(platformConfig).limit(1),
      db.select({ id: platformPricing.id }).from(platformPricing).limit(1),
      db.select({ keyName: platformSecrets.keyName }).from(platformSecrets).orderBy(asc(platformSecrets.keyName)),
      db.select({ n: count() }).from(tenants).where(eq(tenants.status, 'ACTIVE')),
      db.select({ n: count() }).from(tenants).where(eq(tenants.status, 'SUSPENDED')),
      db.select({ n: count() }).from(players).where(isNull(players.erasedAt)),
      db.select({ n: count() }).from(gameSessions).where(eq(gameSessions.status, 'COMPLETED')),
      db.select({ n: count() }).from(vouchers),
      db.select({ n: count() }).from(vouchers).where(eq(vouchers.status, 'REDEEMED')),
    ]);

  const one = (rows: { n: number }[]): number => {
    const row = rows[0];
    if (!row) throw new AppError('INTERNAL_ERROR', 'Something went wrong');
    return row.n;
  };

  return {
    isPlatformLive: configRows[0]?.isPlatformLive ?? false,
    readiness: {
      pricingConfigured: pricingRows.length > 0,
      secretsConfigured: secretRows.map((r) => r.keyName),
    },
    kpis: {
      activeTenants: one(activeTenants),
      suspendedTenants: one(suspendedTenants),
      players: one(playerCount),
      gameSessionsCompleted: one(completedSessions),
      vouchersIssued: one(issuedVouchers),
      vouchersRedeemed: one(redeemedVouchers),
    },
  };
}
