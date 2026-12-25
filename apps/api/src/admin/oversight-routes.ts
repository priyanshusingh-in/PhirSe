import {
  ADMIN_PAGE_SIZE,
  adminOwnerEmailSchema,
  adminPageQuerySchema,
  adminPaidUntilSchema,
  adminTenantPatchSchema,
  campaignReviewRequestSchema,
  complianceLogsQuerySchema,
  renderCampaign,
  type AdminCampaignsResponse,
  type AdminTenant,
  type ComplianceLogsResponse,
  type ComplianceSummary,
} from '@phirse/shared';
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { planState } from '../cafe';
import { enqueue } from '../campaigns/queue';
import { decideCampaign, toCampaigns, type TemplateVars } from '../campaigns/store';
import { sha256Hex } from '../crypto';
import type { Conn } from '../db/client';
import {
  adminAuditLogs,
  admins,
  campaigns,
  cities,
  consentAuditLogs,
  emailTokens,
  paymentOrders,
  players,
  tenants,
  ownerSessions,
} from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { body, randomToken } from '../http';
import { writeAudit } from './audit.ts';
import { requireAdmin, type AdminSession } from './auth.ts';
import { assertEmailReady } from '../providers';
import { resendVerification, sendLink } from '../owner/routes';
import { hashPassword } from './passwords.ts';

/** Business details only: nothing about a cafe's customers. */
async function listTenants(db: Conn, where: SQL | undefined, page: number): Promise<AdminTenant[]> {
  const now = new Date();
  const rows = await db
    .select({ cafe: tenants, city: cities.name })
    .from(tenants)
    .leftJoin(cities, eq(cities.id, tenants.cityId))
    .where(where)
    .orderBy(desc(tenants.createdAt), desc(tenants.id))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset((page - 1) * ADMIN_PAGE_SIZE);
  return rows.map(({ cafe, city }) => ({
    id: cafe.id,
    slug: cafe.slug,
    name: cafe.name,
    ownerEmail: cafe.ownerEmail,
    emailVerified: cafe.emailVerifiedAt !== null,
    status: cafe.status as AdminTenant['status'],
    planState: planState(cafe.planPaidUntil, now),
    paidUntil: cafe.planPaidUntil,
    city,
    createdAt: cafe.createdAt.toISOString(),
  }));
}

async function complianceSummary(db: Conn): Promise<ComplianceSummary> {
  const [present] = await db.select({ n: count() }).from(players).where(isNull(players.erasedAt));
  const [optedOut] = await db
    .select({ n: count() })
    .from(players)
    .where(and(eq(players.globalOptOut, true), isNull(players.erasedAt)));
  const [erased] = await db.select({ n: count() }).from(players).where(isNotNull(players.erasedAt));
  return {
    players: present?.n ?? 0,
    optedOut: optedOut?.n ?? 0,
    erased: erased?.n ?? 0,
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

/** Network offers: every one waiting, oldest first, then the latest decided. */
async function moderationQueue(db: Conn): Promise<AdminCampaignsResponse> {
  const network = eq(campaigns.scope, 'NETWORK_ALL');
  const pending = await db
    .select()
    .from(campaigns)
    .where(and(network, eq(campaigns.status, 'PENDING_APPROVAL')))
    .orderBy(asc(campaigns.createdAt), asc(campaigns.id));
  const recent = await db
    .select()
    .from(campaigns)
    .where(and(network, ne(campaigns.status, 'PENDING_APPROVAL')))
    .orderBy(desc(campaigns.createdAt), desc(campaigns.id))
    .limit(25);
  const cafeIds = [...pending, ...recent].map((row) => row.tenantId);
  const cafes = cafeIds.length === 0 ? [] : await db.select().from(tenants).where(inArray(tenants.id, cafeIds));
  const named = async (rows: (typeof campaigns.$inferSelect)[]) =>
    (await toCampaigns(db, rows)).map((campaign, index) => {
      const row = rows[index];
      const cafe = cafes.find((tenant) => tenant.id === row?.tenantId);
      // The name saved with the campaign is the one that is sent, whatever the cafe is called now.
      const { cafeName } = row?.templateVarsJson as TemplateVars;
      return {
        ...campaign,
        cafeName,
        cafeSlug: cafe?.slug ?? '',
        preview: renderCampaign(campaign.language, cafeName, campaign.message, '[stop link]').text,
      };
    });
  return { pending: await named(pending), recent: await named(recent) };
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

  // Repairs for a cafe whose webhook or mail was lost. Each one is audited; none shows a customer's data.
  app.patch('/tenants/:id/paid-until', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'Cafe not found');
    const { paidUntil } = await body(c, adminPaidUntilSchema);
    const adminId = c.get('admin').id;
    const cafe = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const [changed] = await tx.update(tenants).set({ planPaidUntil: paidUntil }).where(eq(tenants.id, id)).returning({ id: tenants.id });
        if (!changed) throw new AppError('NOT_FOUND', 'Cafe not found');
        await writeAudit(tx, adminId, 'TENANT_PAID_UNTIL_SET', { targetId: id, payload: { paidUntil } });
        const [row] = await listTenants(tx, eq(tenants.id, id), 1);
        return row;
      }),
    );
    return c.json(cafe);
  });

  // The new address must confirm again. Links and sessions for the old address stop working.
  app.patch('/tenants/:id/owner-email', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'Cafe not found');
    const { ownerEmail } = await body(c, adminOwnerEmailSchema);
    const adminId = c.get('admin').id;
    const cafe = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const [taken] = await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.ownerEmail, ownerEmail)).limit(1);
        if (taken && taken.id !== id) throw new AppError('CONFLICT', 'That email already belongs to a cafe');
        const [changed] = await tx
          .update(tenants)
          .set({ ownerEmail, emailVerifiedAt: null, passwordHash: await hashPassword(tx, c.env.PASSWORD_PEPPER, randomToken()) })
          .where(eq(tenants.id, id))
          .returning();
        if (!changed) throw new AppError('NOT_FOUND', 'Cafe not found');
        await tx
          .update(emailTokens)
          .set({ usedAt: new Date() })
          .where(and(eq(emailTokens.tenantId, id), isNull(emailTokens.usedAt)));
        await tx.delete(ownerSessions).where(eq(ownerSessions.tenantId, id));
        // The old password no longer works; the new address sets one, which also confirms it.
        await sendLink(tx, c.env, changed, 'RESET');
        await writeAudit(tx, adminId, 'TENANT_OWNER_EMAIL_CHANGED', { targetId: id });
        const [row] = await listTenants(tx, eq(tenants.id, id), 1);
        return row;
      }),
    );
    return c.json(cafe);
  });

  app.post('/tenants/:id/resend-verification', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'Cafe not found');
    const adminId = c.get('admin').id;
    await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const [cafe] = await tx.select().from(tenants).where(eq(tenants.id, id)).limit(1);
        if (!cafe) throw new AppError('NOT_FOUND', 'Cafe not found');
        await resendVerification(deps, c.env, tx, cafe);
        await writeAudit(tx, adminId, 'TENANT_VERIFY_RESENT', { targetId: id });
      }),
    );
    return c.json({ ok: true });
  });

  /** The last ten payment orders of a cafe, read-only. */
  app.get('/tenants/:id/payments', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'Cafe not found');
    const rows = await deps.openDb(c.env)((db) =>
      db
        .select({
          id: paymentOrders.id,
          amountPaise: paymentOrders.amountPaise,
          discountPaise: paymentOrders.discountPaise,
          status: paymentOrders.status,
          paidAt: paymentOrders.paidAt,
          createdAt: paymentOrders.createdAt,
        })
        .from(paymentOrders)
        .where(eq(paymentOrders.tenantId, id))
        .orderBy(desc(paymentOrders.createdAt))
        .limit(10),
    );
    return c.json({
      orders: rows.map((row) => ({
        ...row,
        paidAt: row.paidAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  });

  app.get('/campaigns', requireAdmin(deps), async (c) => c.json(await deps.openDb(c.env)(moderationQueue)));

  app.post('/campaigns/:id/review', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'Campaign not found');
    const { decision } = await body(c, campaignReviewRequestSchema);
    // Approval queues the offer, so the sender must be ready first.
    if (decision === 'APPROVE') assertEmailReady(c.env);
    const adminId = c.get('admin').id;
    const toSend = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const ids = await decideCampaign(tx, id, decision);
        const action = decision === 'APPROVE' ? 'CAMPAIGN_APPROVED' : 'CAMPAIGN_REJECTED';
        await writeAudit(tx, adminId, action, { targetId: id });
        return ids;
      }),
    );
    // If queueing fails, the hourly sweep queues these again.
    try {
      await enqueue(c.env.CAMPAIGN_QUEUE, toSend);
    } catch {
      console.error('campaign not queued', id);
    }
    return c.json(await deps.openDb(c.env)(moderationQueue));
  });

  app.get('/compliance/summary', requireAdmin(deps), async (c) => c.json(await deps.openDb(c.env)(complianceSummary)));

  app.get('/compliance/logs', requireAdmin(deps), async (c) => {
    const query = complianceLogsQuerySchema.safeParse(c.req.query());
    if (!query.success) throw new AppError('VALIDATION_ERROR', 'Check the request and try again');
    return c.json(await deps.openDb(c.env)((db) => complianceLogs(db, query.data.kind, query.data.page)));
  });

  return app;
}
