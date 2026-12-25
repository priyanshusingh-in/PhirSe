import {
  templateFor,
  type Campaign,
  type CreateCampaignRequest,
  type EstimateRequest,
  type EstimateResponse,
  type Language,
} from '@phirse/shared';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { audienceIds } from '../audience';
import { canServe, type Tenant } from '../cafe';
import type { Conn, Db } from '../db/client';
import { campaignRecipients, campaigns } from '../db/schema';
import { AppError } from '../errors';
import { currentPricing } from '../pricing';
import { applyEntry, lockTenant } from '../wallet';

export type CampaignRow = typeof campaigns.$inferSelect;

export interface TemplateVars {
  language: Language;
  cafeName: string;
  message: string;
}

/** Network offers are a Pro plan feature and reach people by their network consent, not by this cafe's games. */
function checkTarget(tenant: Tenant, { scope, segment }: EstimateRequest): void {
  if (!canServe(tenant, new Date())) {
    throw new AppError('PLAN_LAPSED', 'Offers need a confirmed email and a paid plan');
  }
  if (scope !== 'NETWORK_ALL') return;
  if (tenant.planTier !== 'PRO') throw new AppError('PRO_PLAN_REQUIRED', 'Network offers need the Pro plan');
  if (segment !== 'ALL') throw new AppError('VALIDATION_ERROR', 'Network offers go to everyone who agreed');
}

export async function estimate(db: Conn, tenant: Tenant, target: EstimateRequest): Promise<EstimateResponse> {
  checkTarget(tenant, target);
  const unitPricePaise = (await currentPricing(db)).whatsappMarketingPaise;
  const recipientCount = (await audienceIds(db, tenant.id, target.scope, target.segment, new Date())).length;
  return {
    recipientCount,
    unitPricePaise,
    totalCostPaise: recipientCount * unitPricePaise,
    walletBalancePaise: tenant.walletBalancePaise,
  };
}

/**
 * Snapshot the audience and hold the cost, in one transaction. Returns the ids to put on the queue: none while a
 * network offer waits for approval.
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

    const unitPricePaise = (await currentPricing(tx)).whatsappMarketingPaise;
    const ids = await audienceIds(tx, tenantId, input.scope, input.segment, new Date());
    if (ids.length === 0) throw new AppError('NO_AUDIENCE', 'Nobody can get this offer right now');
    const totalCostPaise = ids.length * unitPricePaise;
    if (totalCostPaise > input.maxCostPaise) {
      throw new AppError('CONFLICT', 'The audience or price changed. Check the new cost.');
    }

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
        unitPricePaise,
        totalCostPaise,
        status,
        idempotencyKey: key,
      })
      .returning({ id: campaigns.id });
    if (!campaign) throw new Error('campaign not created');

    const held = await applyEntry(tx, {
      tenantId,
      type: 'DEBIT_CAMPAIGN_HOLD',
      amountPaise: -totalCostPaise,
      referenceId: campaign.id,
      idempotencyKey: `campaign:${campaign.id}`,
    });
    if (!held) throw new AppError('INSUFFICIENT_BALANCE', 'Add money to your wallet first');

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

/** Give back the price of one message that will not arrive. The key makes it happen once. */
export async function refundRecipient(tx: Conn, campaign: CampaignRow, recipientId: string): Promise<void> {
  await applyEntry(tx, {
    tenantId: campaign.tenantId,
    type: 'REFUND_FAILED_DELIVERY',
    amountPaise: campaign.unitPricePaise,
    referenceId: campaign.id,
    idempotencyKey: `campaign-refund:${recipientId}`,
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
      unitPricePaise: row.unitPricePaise,
      totalCostPaise: row.totalCostPaise,
      status: row.status as Campaign['status'],
      progress: { waiting, sent: of('SENT'), delivered: of('DELIVERED'), failed: of('FAILED'), skipped: of('SKIPPED_COOLDOWN') },
      createdAt: row.createdAt.toISOString(),
    };
  });
}

/**
 * The Super-Admin's decision on a waiting network offer, taken once. Rejecting returns the whole hold. Returns the
 * ids to queue.
 */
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
  if (decision === 'REJECT') {
    await applyEntry(tx, {
      tenantId: campaign.tenantId,
      type: 'REFUND_FAILED_DELIVERY',
      amountPaise: campaign.totalCostPaise,
      referenceId: campaign.id,
      idempotencyKey: `campaign-rejected:${campaign.id}`,
    });
    return [];
  }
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
