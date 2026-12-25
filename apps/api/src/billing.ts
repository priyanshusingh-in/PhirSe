import type { BillingSummary, PaymentOrder, PlanTier } from '@phirse/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { readSecret } from './admin/integrations.ts';
import { planState, type Tenant } from './cafe';
import { parseKeyRing } from './crypto';
import type { Conn, Db } from './db/client';
import { otpUsageMonthly, paymentOrders, tenants, walletLedger } from './db/schema';
import type { Env } from './env';
import { AppError } from './errors';
import { currentPricing } from './pricing';
import { createProviders, isMockMode } from './providers';
import { createRazorpay } from './providers/razorpay';
import type { PaymentProvider } from './providers/types';
import { indiaDay } from './time';
import { applyEntry, lockTenant } from './wallet';

/** Razorpay's keys live encrypted in the database, set by the Super-Admin. */
async function payments(db: Db, env: Env): Promise<{ provider: PaymentProvider; keyId: string | null }> {
  if (isMockMode(env)) return { provider: createProviders(env).payments, keyId: null };
  const ring = parseKeyRing(env.ENCRYPTION_KEYS);
  const keyId = await readSecret(db, ring, 'RAZORPAY_KEY_ID');
  const keySecret = await readSecret(db, ring, 'RAZORPAY_KEY_SECRET');
  const webhookSecret = await readSecret(db, ring, 'RAZORPAY_WEBHOOK_SECRET');
  if (keyId === null || keySecret === null || webhookSecret === null) {
    throw new AppError('PAYMENT_UNAVAILABLE', 'Payments are not set up yet');
  }
  return { provider: createRazorpay({ keyId, keySecret, webhookSecret }), keyId };
}

export type Purchase = { kind: 'TOPUP'; amountPaise: number } | { kind: 'SUBSCRIPTION'; tier: PlanTier };

/** Record what is being bought and open a payment order for it. Nothing is credited until the webhook. */
export async function createPaymentOrder(db: Db, env: Env, tenantId: string, purchase: Purchase): Promise<PaymentOrder> {
  const { provider, keyId } = await payments(db, env);
  let amountPaise: number;
  if (purchase.kind === 'TOPUP') amountPaise = purchase.amountPaise;
  else {
    const prices = await currentPricing(db);
    amountPaise = purchase.tier === 'PRO' ? prices.proPlanPaise : prices.basePlanPaise;
  }
  const [row] = await db
    .insert(paymentOrders)
    .values({ tenantId, kind: purchase.kind, planTier: purchase.kind === 'SUBSCRIPTION' ? purchase.tier : null, amountPaise })
    .returning({ id: paymentOrders.id });
  if (!row) throw new Error('payment order not created');
  let orderId: string;
  try {
    ({ orderId } = await provider.createOrder(amountPaise, row.id));
  } catch {
    throw new AppError('PAYMENT_UNAVAILABLE', 'We could not start the payment. Try again.');
  }
  await db.update(paymentOrders).set({ providerOrderId: orderId }).where(eq(paymentOrders.id, row.id));
  return keyId === null
    ? { checkout: 'mock', orderId, amountPaise }
    : { checkout: 'razorpay', orderId, amountPaise, keyId };
}

/**
 * One month from the later of today and the paid-until date. A change of tier starts today, so that cheap months
 * bought ahead do not turn into months of the dearer plan.
 */
async function extendPlan(tx: Conn, tenantId: string, tier: string, now: Date): Promise<void> {
  const tenant = await lockTenant(tx, tenantId);
  const today = indiaDay(now);
  const keep = tenant.planTier === tier && tenant.planPaidUntil !== null && tenant.planPaidUntil > today;
  const from = keep ? tenant.planPaidUntil : today;
  await tx
    .update(tenants)
    .set({ planTier: tier, planPaidUntil: sql`(${from}::date + interval '1 month')::date` })
    .where(eq(tenants.id, tenantId));
}

/** Apply a signed "order paid" event. The order turns from CREATED to PAID once, however often the event arrives. */
export async function handlePaymentWebhook(db: Db, env: Env, rawBody: string, signature: string): Promise<void> {
  const { provider } = await payments(db, env);
  let event: { type: string; orderId: string };
  try {
    event = await provider.parseWebhook(rawBody, signature);
  } catch {
    throw new AppError('SIGNATURE_INVALID', 'Signature check failed');
  }
  if (event.type !== 'order.paid' || !event.orderId) return;
  const now = new Date();
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ tenantId: paymentOrders.tenantId })
      .from(paymentOrders)
      .where(eq(paymentOrders.providerOrderId, event.orderId));
    if (!found) return;
    await lockTenant(tx, found.tenantId);
    const [order] = await tx
      .update(paymentOrders)
      .set({ status: 'PAID', paidAt: now })
      .where(and(eq(paymentOrders.providerOrderId, event.orderId), eq(paymentOrders.status, 'CREATED')))
      .returning();
    if (!order) return;
    if (order.kind === 'SUBSCRIPTION') await extendPlan(tx, order.tenantId, order.planTier ?? 'BASE', now);
    else {
      await applyEntry(tx, {
        tenantId: order.tenantId,
        type: 'CREDIT_TOPUP',
        amountPaise: order.amountPaise,
        referenceId: order.id,
        idempotencyKey: `topup:${order.id}`,
      });
    }
  });
}

export async function billingSummary(db: Conn, tenant: Tenant, now: Date): Promise<BillingSummary> {
  const prices = await currentPricing(db);
  const [usage] = await db
    .select()
    .from(otpUsageMonthly)
    .where(and(eq(otpUsageMonthly.tenantId, tenant.id), eq(otpUsageMonthly.yearMonth, indiaDay(now).slice(0, 7))));
  const ledger = await db
    .select()
    .from(walletLedger)
    .where(eq(walletLedger.tenantId, tenant.id))
    .orderBy(desc(walletLedger.createdAt), desc(walletLedger.id))
    .limit(50);
  const tier = tenant.planTier as PlanTier;
  return {
    walletBalancePaise: tenant.walletBalancePaise,
    plan: { tier, state: planState(tenant.planPaidUntil, now), paidUntil: tenant.planPaidUntil },
    prices: {
      basePlanPaise: prices.basePlanPaise,
      proPlanPaise: prices.proPlanPaise,
      baseOtpQuota: prices.baseOtpQuota,
      proOtpQuota: prices.proOtpQuota,
      otpOveragePaise: prices.otpOveragePaise,
      whatsappMarketingPaise: prices.whatsappMarketingPaise,
    },
    otp: {
      quota: tier === 'PRO' ? prices.proOtpQuota : prices.baseOtpQuota,
      used: usage?.otpsSent ?? 0,
      overageChargedPaise: usage?.overageChargedPaise ?? 0,
    },
    ledger: ledger.map((row) => ({
      id: row.id,
      entryType: row.entryType as BillingSummary['ledger'][number]['entryType'],
      amountPaise: row.amountPaise,
      balanceAfterPaise: row.balanceAfterPaise,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
