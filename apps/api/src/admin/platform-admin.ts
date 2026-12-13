import type {
  AdminOverview,
  AdminPlatformConfig,
  AdminPlatformConfigPatch,
  PricingInput,
  PricingVersion,
} from '@phirse/shared';
import { and, asc, count, desc, eq, gte, isNotNull, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  gameSessions,
  otpVerifications,
  platformConfig,
  platformPricing,
  platformSecrets,
  players,
  tenants,
  vouchers,
} from '../db/schema';
import { AppError } from '../errors';
import { writeAudit } from './audit.ts';

const CONFIG_NOT_FOUND = 'Platform config is not set up; run the seed';
const CONFIG_TARGET = 'platform_config';

function toConfig(row: typeof platformConfig.$inferSelect): AdminPlatformConfig {
  return {
    isPlatformLive: row.isPlatformLive,
    playerComingSoonHeadline: row.playerComingSoonHeadline,
    playerComingSoonSubtext: row.playerComingSoonSubtext,
    partnerComingSoonHeadline: row.partnerComingSoonHeadline,
    partnerComingSoonSubtext: row.partnerComingSoonSubtext,
    supportEmail: row.supportEmail,
    updatedAt: row.updatedAt.toISOString(),
    updatedByAdminId: row.updatedByAdminId,
  };
}

function toPricingVersion(row: typeof platformPricing.$inferSelect): PricingVersion {
  return {
    id: row.id,
    basePlanPaise: row.basePlanPaise,
    proPlanPaise: row.proPlanPaise,
    baseOtpQuota: row.baseOtpQuota,
    proOtpQuota: row.proOtpQuota,
    otpOveragePaise: row.otpOveragePaise,
    whatsappMarketingPaise: row.whatsappMarketingPaise,
    configuredByAdminId: row.configuredByAdminId,
    activeFrom: row.activeFrom.toISOString(),
  };
}

/** Newest pricing row first: `created_at` descending, then `id` descending. */
function newestPricingFirst() {
  return [desc(platformPricing.createdAt), desc(platformPricing.id)] as const;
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

    const changes: Partial<Record<keyof Omit<AdminPlatformConfigPatch, 'isPlatformLive'>, { from: string; to: string }>> = {};
    const set: Partial<{
      playerComingSoonHeadline: string;
      playerComingSoonSubtext: string;
      partnerComingSoonHeadline: string;
      partnerComingSoonSubtext: string;
      supportEmail: string;
      isPlatformLive: boolean;
      updatedByAdminId: string;
      updatedAt: Date;
    }> = {};

    if (patch.playerComingSoonHeadline !== undefined && patch.playerComingSoonHeadline !== current.playerComingSoonHeadline) {
      changes.playerComingSoonHeadline = { from: current.playerComingSoonHeadline, to: patch.playerComingSoonHeadline };
      set.playerComingSoonHeadline = patch.playerComingSoonHeadline;
    }
    if (patch.playerComingSoonSubtext !== undefined && patch.playerComingSoonSubtext !== current.playerComingSoonSubtext) {
      changes.playerComingSoonSubtext = { from: current.playerComingSoonSubtext, to: patch.playerComingSoonSubtext };
      set.playerComingSoonSubtext = patch.playerComingSoonSubtext;
    }
    if (patch.partnerComingSoonHeadline !== undefined && patch.partnerComingSoonHeadline !== current.partnerComingSoonHeadline) {
      changes.partnerComingSoonHeadline = { from: current.partnerComingSoonHeadline, to: patch.partnerComingSoonHeadline };
      set.partnerComingSoonHeadline = patch.partnerComingSoonHeadline;
    }
    if (patch.partnerComingSoonSubtext !== undefined && patch.partnerComingSoonSubtext !== current.partnerComingSoonSubtext) {
      changes.partnerComingSoonSubtext = { from: current.partnerComingSoonSubtext, to: patch.partnerComingSoonSubtext };
      set.partnerComingSoonSubtext = patch.partnerComingSoonSubtext;
    }
    if (patch.supportEmail !== undefined && patch.supportEmail !== current.supportEmail) {
      changes.supportEmail = { from: current.supportEmail, to: patch.supportEmail };
      set.supportEmail = patch.supportEmail;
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
      .values({
        basePlanPaise: input.basePlanPaise,
        proPlanPaise: input.proPlanPaise,
        baseOtpQuota: input.baseOtpQuota,
        proOtpQuota: input.proOtpQuota,
        otpOveragePaise: input.otpOveragePaise,
        whatsappMarketingPaise: input.whatsappMarketingPaise,
        configuredByAdminId: adminId,
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new AppError('INTERNAL_ERROR', 'Something went wrong');
    await writeAudit(tx, adminId, 'PLATFORM_PRICING_SET', {
      targetId: row.id,
      payload: {
        basePlanPaise: row.basePlanPaise,
        proPlanPaise: row.proPlanPaise,
        baseOtpQuota: row.baseOtpQuota,
        proOtpQuota: row.proOtpQuota,
        otpOveragePaise: row.otpOveragePaise,
        whatsappMarketingPaise: row.whatsappMarketingPaise,
      },
    });
    return toPricingVersion(row);
  });
}

/** Readiness checklist and KPI counts. A missing config row counts as not live. */
export async function getOverview(db: Db): Promise<AdminOverview> {
  const otpCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [configRows, pricingRows, secretRows, activeTenants, suspendedTenants, playerCount, completedSessions, issuedVouchers, redeemedVouchers, verifiedOtps] =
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
      db
        .select({ n: count() })
        .from(otpVerifications)
        .where(and(isNotNull(otpVerifications.verifiedAt), gte(otpVerifications.verifiedAt, otpCutoff))),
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
      otpVerifiedLast30Days: one(verifiedOtps),
    },
  };
}
