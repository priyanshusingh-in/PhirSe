import {
  ADMIN_PAGE_SIZE,
  adminPageQuerySchema,
  adminTenantPatchSchema,
  complianceLogsQuerySchema,
  otpBreakerPatchSchema,
  type AdminTenant,
  type ComplianceLogsResponse,
  type ComplianceSummary,
  type OtpBreaker,
} from '@phirse/shared';
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, or, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { planState } from '../cafe';
import { sha256Hex } from '../crypto';
import type { Conn } from '../db/client';
import {
  adminAuditLogs,
  admins,
  cities,
  consentAuditLogs,
  metaAlerts,
  otpUsageMonthly,
  otpVerifications,
  platformConfig,
  players,
  tenants,
} from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { body } from '../http';
import { indiaDay, startOfIndiaDay } from '../time';
import { writeAudit } from './audit.ts';
import { requireAdmin, type AdminSession } from './auth.ts';

/** Business details only: nothing about a cafe's customers. */
async function listTenants(db: Conn, where: SQL | undefined, page: number): Promise<AdminTenant[]> {
  const now = new Date();
  const rows = await db
    .select({ cafe: tenants, city: cities.name, otps: otpUsageMonthly.otpsSent })
    .from(tenants)
    .leftJoin(cities, eq(cities.id, tenants.cityId))
    .leftJoin(
      otpUsageMonthly,
      and(eq(otpUsageMonthly.tenantId, tenants.id), eq(otpUsageMonthly.yearMonth, indiaDay(now).slice(0, 7))),
    )
    .where(where)
    .orderBy(desc(tenants.createdAt), desc(tenants.id))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset((page - 1) * ADMIN_PAGE_SIZE);
  return rows.map(({ cafe, city, otps }) => ({
    id: cafe.id,
    slug: cafe.slug,
    name: cafe.name,
    ownerEmail: cafe.ownerEmail,
    emailVerified: cafe.emailVerifiedAt !== null,
    status: cafe.status as AdminTenant['status'],
    planTier: cafe.planTier as AdminTenant['planTier'],
    planState: planState(cafe.planPaidUntil, now),
    paidUntil: cafe.planPaidUntil,
    walletBalancePaise: cafe.walletBalancePaise,
    otpsThisMonth: otps ?? 0,
    city,
    createdAt: cafe.createdAt.toISOString(),
  }));
}

async function otpBreaker(db: Conn, now: Date): Promise<OtpBreaker> {
  const [config] = await db.select().from(platformConfig).limit(1);
  if (!config) throw new AppError('NOT_FOUND', 'Platform config is not set up; run the seed');
  const [sent] = await db
    .select({ n: count() })
    .from(otpVerifications)
    .where(gte(otpVerifications.createdAt, startOfIndiaDay(now)));
  const running = config.otpOverrideUntil !== null && config.otpOverrideUntil > now;
  return {
    sentToday: sent?.n ?? 0,
    dailyLimitGlobal: config.otpDailyLimitGlobal,
    dailyLimitPerTenant: config.otpDailyLimitPerTenant,
    overrideUntil: running ? (config.otpOverrideUntil?.toISOString() ?? null) : null,
  };
}

async function complianceSummary(db: Conn): Promise<ComplianceSummary> {
  const [present] = await db.select({ n: count() }).from(players).where(isNull(players.erasedAt));
  const [optedOut] = await db
    .select({ n: count() })
    .from(players)
    .where(and(eq(players.globalOptOut, true), isNull(players.erasedAt)));
  const [erased] = await db.select({ n: count() }).from(players).where(isNotNull(players.erasedAt));
  const alerts = await db.select().from(metaAlerts).orderBy(desc(metaAlerts.createdAt), desc(metaAlerts.id)).limit(20);
  return {
    players: present?.n ?? 0,
    optedOut: optedOut?.n ?? 0,
    erased: erased?.n ?? 0,
    otpBreaker: await otpBreaker(db, new Date()),
    metaAlerts: alerts.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
  };
}

async function complianceLogs(db: Conn, kind: 'consent' | 'admin', page: number): Promise<ComplianceLogsResponse> {
  const offset = (page - 1) * ADMIN_PAGE_SIZE;
  if (kind === 'admin') {
    const rows = await db
      .select({ log: adminAuditLogs, email: admins.email })
      .from(adminAuditLogs)
      .innerJoin(admins, eq(admins.id, adminAuditLogs.adminId))
      .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
      .limit(ADMIN_PAGE_SIZE + 1)
      .offset(offset);
    return {
      kind,
      hasMore: rows.length > ADMIN_PAGE_SIZE,
      logs: rows.slice(0, ADMIN_PAGE_SIZE).map(({ log, email }) => ({
        id: log.id,
        adminEmail: email,
        action: log.action,
        targetId: log.targetId,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }
  const rows = await db
    .select()
    .from(consentAuditLogs)
    .orderBy(desc(consentAuditLogs.createdAt), desc(consentAuditLogs.id))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset);
  const logs = await Promise.all(
    rows.slice(0, ADMIN_PAGE_SIZE).map(async (row) => ({
      id: row.id,
      // Enough to follow one person's rows, not to find them.
      player: (await sha256Hex(row.playerId)).slice(0, 8),
      action: row.action as 'OPT_IN' | 'OPT_OUT' | 'ERASURE',
      scope: row.scope,
      textVersion: row.consentTextVersion,
      createdAt: row.createdAt.toISOString(),
    })),
  );
  return { kind, hasMore: rows.length > ADMIN_PAGE_SIZE, logs };
}

/** Super-Admin: cafes with suspend and activate, and the compliance view. */
export function oversightRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.get('/tenants', requireAdmin(deps), async (c) => {
    const query = adminPageQuerySchema.safeParse(c.req.query());
    if (!query.success) throw new AppError('VALIDATION_ERROR', 'Check the search and try again');
    const { search, page } = query.data;
    // `%` and `_` in a search are letters to find, not patterns.
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    const where = search === '' ? undefined : or(ilike(tenants.name, like), ilike(tenants.slug, like), ilike(tenants.ownerEmail, like));
    const rows = await deps.openDb(c.env)((db) => listTenants(db, where, page));
    return c.json({ tenants: rows.slice(0, ADMIN_PAGE_SIZE), hasMore: rows.length > ADMIN_PAGE_SIZE });
  });

  app.patch('/tenants/:id', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'Cafe not found');
    const { status } = await body(c, adminTenantPatchSchema);
    const adminId = c.get('admin').id;
    const cafe = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const [changed] = await tx.update(tenants).set({ status }).where(eq(tenants.id, id)).returning({ id: tenants.id });
        if (!changed) throw new AppError('NOT_FOUND', 'Cafe not found');
        await writeAudit(tx, adminId, status === 'SUSPENDED' ? 'TENANT_SUSPENDED' : 'TENANT_ACTIVATED', { targetId: id });
        const [row] = await listTenants(tx, eq(tenants.id, id), 1);
        return row;
      }),
    );
    return c.json(cafe);
  });

  app.get('/compliance/summary', requireAdmin(deps), async (c) => c.json(await deps.openDb(c.env)(complianceSummary)));

  app.get('/compliance/logs', requireAdmin(deps), async (c) => {
    const query = complianceLogsQuerySchema.safeParse(c.req.query());
    if (!query.success) throw new AppError('VALIDATION_ERROR', 'Check the request and try again');
    return c.json(await deps.openDb(c.env)((db) => complianceLogs(db, query.data.kind, query.data.page)));
  });

  app.patch('/compliance/otp-breaker', requireAdmin(deps), async (c) => {
    const patch = await body(c, otpBreakerPatchSchema);
    const adminId = c.get('admin').id;
    const breaker = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const now = new Date();
        const set: Partial<typeof platformConfig.$inferInsert> = {};
        if (patch.dailyLimitGlobal !== undefined) set.otpDailyLimitGlobal = patch.dailyLimitGlobal;
        if (patch.dailyLimitPerTenant !== undefined) set.otpDailyLimitPerTenant = patch.dailyLimitPerTenant;
        if (patch.overrideHours !== undefined) {
          set.otpOverrideUntil = patch.overrideHours === 0 ? null : new Date(now.getTime() + patch.overrideHours * 3_600_000);
        }
        await tx.update(platformConfig).set(set).where(eq(platformConfig.id, 1));
        await writeAudit(tx, adminId, 'OTP_BREAKER_UPDATED', { targetId: 'platform_config', payload: patch });
        return otpBreaker(tx, now);
      }),
    );
    return c.json(breaker);
  });

  return app;
}
