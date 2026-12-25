import {
  templateFor,
  type Campaign,
  type CreateCampaignRequest,
  type EstimateRequest,
  type EstimateResponse,
  type Language,
  SUSPENDED_TEXT,
} from '@phirse/shared';
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { audienceIds } from '../audience';
import { canServe, type Tenant } from '../cafe';
import type { Conn, Db } from '../db/client';
import { campaignRecipients, campaigns } from '../db/schema';
import { AppError } from '../errors';
import { lockTenant } from '../tenant-lock';

export type CampaignRow = typeof campaigns.$inferSelect;

export interface TemplateVars {
  language: Language;
  cafeName: string;
  message: string;
}

/** Offers from the whole platform in any rolling 24 hours. Owner mail is not counted and keeps the other 20. */
export const DAILY_SEND_CAP = 80;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The platform-wide lock on the cap. Always taken after the cafe's row lock, so the two never wait on each other. */
const DAILY_CAP_LOCK = 4_120_801;

export const dayAgo = (now: Date) => new Date(now.getTime() - DAY_MS);

export async function lockDailyCap(tx: Conn): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${DAILY_CAP_LOCK})`);
}

/** Recipients whose send was started since `since`. A failed or unknown send still counts; a released claim does not. */
export async function claimsSince(db: Conn, since: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(campaignRecipients).where(gte(campaignRecipients.claimedAt, since));
  return row?.n ?? 0;
}

/**
 * Offer recipients waiting for a send: queued, not started, in a QUEUED or SENDING campaign. Campaigns waiting for
 * approval do not count. With `updatedBefore`, only the rows last touched before that time (the sweep's "stuck" ones).
 */
export async function waitingForSend(db: Conn, updatedBefore?: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(campaignRecipients)
    .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
    .where(
      and(
        eq(campaignRecipients.status, 'QUEUED'),
        isNull(campaignRecipients.claimedAt),
        inArray(campaigns.status, ['QUEUED', 'SENDING']),
        updatedBefore ? lt(campaignRecipients.updatedAt, updatedBefore) : undefined,
      ),
    );
  return row?.n ?? 0;
}

/** Network offers are a cafe's paid-plan feature: they reach people by their network consent, not by this cafe's games. */
function checkTarget(tenant: Tenant, { scope, segment }: EstimateRequest): void {
  if (tenant.status !== 'ACTIVE') throw new AppError('FORBIDDEN', SUSPENDED_TEXT);
  if (!canServe(tenant, new Date())) {
    throw new AppError('PLAN_LAPSED', 'Offers need a confirmed email and a paid plan');
  }
  if (scope === 'NETWORK_ALL' && segment !== 'ALL') {
    throw new AppError('VALIDATION_ERROR', 'Network offers go to everyone who agreed');
  }
}

/**
 * The owner's quote: how many go out now (the cap less what the last 24 hours and the waiting offers already use)
 * and how many follow over the next days. Network offers start only after admin approval.
 */
export async function estimate(db: Conn, tenant: Tenant, target: EstimateRequest): Promise<EstimateResponse> {
  checkTarget(tenant, target);
  const now = new Date();
  const recipientCount = (await audienceIds(db, tenant.id, target.scope, target.segment, now)).length;
  const used = (await claimsSince(db, dayAgo(now))) + (await waitingForSend(db));
  const sendNowCount = Math.min(recipientCount, Math.max(0, DAILY_SEND_CAP - used));
  return { recipientCount, sendNowCount, waitingCount: recipientCount - sendNowCount };
}

/**
 * Snapshot the audience, in one transaction. Returns the ids to put on the queue: none while a network offer waits
 * for approval.
 */
export async function createCampaign(
  db: Db,
  tenantId: string,
  input: CreateCampaignRequest,
): Promise<{ id: string; toSend: string[] }> {
  const key = `${tenantId}:${input.requestId}`;
  return db.transaction(async (tx) => {
    const tenant = await lockTenant(tx, tenantId);
    const [existing] = await tx.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.idempotencyKey, key));
    if (existing) return { id: existing.id, toSend: [] };
    checkTarget(tenant, input);

    const ids = await audienceIds(tx, tenantId, input.scope, input.segment, new Date());
    if (ids.length === 0) throw new AppError('NO_AUDIENCE', 'Nobody can get this offer right now');

    const status = input.scope === 'NETWORK_ALL' ? 'PENDING_APPROVAL' : 'QUEUED';
    const vars: TemplateVars = { language: input.language, cafeName: tenant.name, message: input.message };
    const [campaign] = await tx
      .insert(campaigns)
      .values({
        tenantId,
        scope: input.scope,
        segment: input.segment,
        templateId: templateFor(input.language).id,
        templateVarsJson: vars,
        recipientCount: ids.length,
        status,
        idempotencyKey: key,
      })
      .returning({ id: campaigns.id });
    if (!campaign) throw new Error('campaign not created');

    const recipients: string[] = [];
    for (let at = 0; at < ids.length; at += 100) {
      const rows = await tx
        .insert(campaignRecipients)
        .values(ids.slice(at, at + 100).map((playerId) => ({ campaignId: campaign.id, playerId })))
        .returning({ id: campaignRecipients.id });
      recipients.push(...rows.map((row) => row.id));
    }
    return { id: campaign.id, toSend: status === 'QUEUED' ? recipients : [] };
  });
}

/** A campaign is over when nothing is left to send. */
export async function completeIfDone(db: Conn, campaignId: string): Promise<void> {
  await db
    .update(campaigns)
    .set({ status: 'COMPLETED' })
    .where(
      and(
        eq(campaigns.id, campaignId),
        inArray(campaigns.status, ['QUEUED', 'SENDING']),
        sql`not exists (select 1 from ${campaignRecipients} where ${campaignRecipients.campaignId} = ${campaignId} and ${campaignRecipients.status} = 'QUEUED')`,
      ),
    );
}

export async function toCampaigns(db: Conn, rows: CampaignRow[]): Promise<Campaign[]> {
  if (rows.length === 0) return [];
  const tallies = await db
    .select({ campaignId: campaignRecipients.campaignId, status: campaignRecipients.status, n: count() })
    .from(campaignRecipients)
    .where(
      inArray(
        campaignRecipients.campaignId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(campaignRecipients.campaignId, campaignRecipients.status);
  return rows.map((row) => {
    const of = (status: string) => tallies.find((t) => t.campaignId === row.id && t.status === status)?.n ?? 0;
    const vars = row.templateVarsJson as TemplateVars;
    // A rejected campaign keeps its rows, but nothing is waiting.
    const waiting = row.status === 'REJECTED' ? 0 : of('QUEUED');
    return {
      id: row.id,
      scope: row.scope as Campaign['scope'],
      segment: row.segment as Campaign['segment'],
      language: vars.language,
      message: vars.message,
      recipientCount: row.recipientCount,
      status: row.status as Campaign['status'],
      progress: { waiting, sent: of('SENT'), failed: of('FAILED'), skipped: of('SKIPPED_COOLDOWN') },
      createdAt: row.createdAt.toISOString(),
    };
  });
}

/** The Super-Admin's decision on a waiting network offer, taken once. Returns the ids to queue. */
export async function decideCampaign(tx: Conn, id: string, decision: 'APPROVE' | 'REJECT'): Promise<string[]> {
  const [found] = await tx.select({ tenantId: campaigns.tenantId }).from(campaigns).where(eq(campaigns.id, id));
  if (!found) throw new AppError('NOT_FOUND', 'Campaign not found');
  await lockTenant(tx, found.tenantId);
  const [campaign] = await tx
    .update(campaigns)
    .set({ status: decision === 'APPROVE' ? 'QUEUED' : 'REJECTED' })
    .where(and(eq(campaigns.id, id), eq(campaigns.status, 'PENDING_APPROVAL')))
    .returning();
  if (!campaign) throw new AppError('CONFLICT', 'This campaign was already decided');
  if (decision === 'REJECT') return [];
  // The hourly sweep counts its hour from now, not from when the cafe asked.
  const rows = await tx
    .update(campaignRecipients)
    .set({ updatedAt: new Date() })
    .where(eq(campaignRecipients.campaignId, id))
    .returning({ id: campaignRecipients.id });
  return rows.map((row) => row.id);
}

export async function ownCampaigns(db: Conn, tenantId: string): Promise<Campaign[]> {
  const rows = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.tenantId, tenantId))
    .orderBy(desc(campaigns.createdAt), desc(campaigns.id))
    .limit(50);
  return toCampaigns(db, rows);
}
