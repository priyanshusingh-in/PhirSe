import {
  SUSPENDED_TEXT,
  type BillingQuote,
  type BillingSummary,
  type PaymentOrder,
  type SubscribeRequest,
  type SubscribeResult,
  type VerifyPaymentRequest,
  type VerifyPaymentResult,
} from '@phirse/shared';
import { and, count, desc, eq, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { readSecret } from './admin/integrations.ts';
import { planState, type Tenant } from './cafe';
import {
  COUPON_PROBLEM_TEXT,
  NOT_ALLOWED_TEXT,
  PRICE_CHANGED_TEXT,
  couponProblem,
  daysLeft,
  discountPaise,
  normalizeCouponCode,
  paymentMethod,
  type PaymentMethod,
} from './coupons';
import { parseKeyRing } from './crypto';
import type { Conn, Db } from './db/client';
import { couponRedemptions, coupons, paymentOrders, tenants } from './db/schema';
import type { Env } from './env';
import { AppError } from './errors';
import { currentPricing } from './pricing';
import { createProviders, isMockMode } from './providers';
import { createRazorpay } from './providers/razorpay';
import type { PaymentProvider } from './providers/types';
import { lockTenant } from './tenant-lock';
import { indiaDay } from './time';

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

/** Razorpay's adapter has no timeout; a hung call must not keep the cafe and coupon row locks for ever. */
const RAZORPAY_TIMEOUT_MS = 10_000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('payment provider timed out'));
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

interface Pricing {
  planPaise: number;
  coupon: { id: string; code: string } | null;
  discountPaise: number;
  finalPaise: number;
  method: PaymentMethod;
}

/**
 * The price this cafe pays now. A coupon must be valid for the cafe and have a use left, counting paid uses and
 * unpaid coupon orders. An unpaid order holds its use until it is paid: nothing expires the hold, because Razorpay
 * cannot cancel an order. Inside a transaction, pass `lock`: the coupon row is then locked too, so two cafes cannot
 * both take the last use. The caller must lock the cafe first.
 */
async function price(db: Conn, tenant: Tenant, couponCode: string | undefined, now: Date, lock: boolean): Promise<Pricing> {
  const planPaise = (await currentPricing(db)).planPaise;
  const code = normalizeCouponCode(couponCode ?? '');
  if (code === '') {
    const finalPaise = planPaise;
    return { planPaise, coupon: null, discountPaise: 0, finalPaise, method: paymentMethod(finalPaise, daysLeft(tenant.planPaidUntil, indiaDay(now))) };
  }

  const lookup = db.select().from(coupons).where(eq(coupons.code, code)).limit(1);
  const [coupon] = lock ? await lookup.for('update') : await lookup;
  if (!coupon) throw new AppError('VALIDATION_ERROR', COUPON_PROBLEM_TEXT.UNKNOWN);

  const discount = discountPaise(planPaise, coupon.percentOff);
  const finalPaise = planPaise - discount;
  const [redeemed] = await db.select({ n: count() }).from(couponRedemptions).where(eq(couponRedemptions.couponId, coupon.id));
  // The cafe's own open order at this same price is the one startPayment reuses, so it is not counted a second time.
  const [held] = await db
    .select({ n: count() })
    .from(paymentOrders)
    .where(
      and(
        eq(paymentOrders.couponId, coupon.id),
        eq(paymentOrders.status, 'CREATED'),
        or(ne(paymentOrders.tenantId, tenant.id), ne(paymentOrders.amountPaise, finalPaise)),
      ),
    );
  const [own] = await db
    .select({ n: count() })
    .from(couponRedemptions)
    .where(and(eq(couponRedemptions.couponId, coupon.id), eq(couponRedemptions.tenantId, tenant.id)));
  const [openOther] = await db
    .select({ n: count() })
    .from(paymentOrders)
    .where(
      and(
        eq(paymentOrders.couponId, coupon.id),
        eq(paymentOrders.tenantId, tenant.id),
        eq(paymentOrders.status, 'CREATED'),
        ne(paymentOrders.amountPaise, finalPaise),
      ),
    );

  const problem = couponProblem(
    coupon,
    indiaDay(now),
    (redeemed?.n ?? 0) + (held?.n ?? 0),
    (own?.n ?? 0) > 0,
    (openOther?.n ?? 0) > 0,
  );
  if (problem) throw new AppError('VALIDATION_ERROR', COUPON_PROBLEM_TEXT[problem]);

  return {
    planPaise,
    coupon: { id: coupon.id, code: coupon.code },
    discountPaise: discount,
    finalPaise,
    method: paymentMethod(finalPaise, daysLeft(tenant.planPaidUntil, indiaDay(now))),
  };
}

/** `POST /billing/quote`: the price with the coupon, and how it would be paid. Nothing is reserved. */
export async function quoteBilling(db: Conn, tenant: Tenant, couponCode: string | undefined, now: Date): Promise<BillingQuote> {
  const p = await price(db, tenant, couponCode, now, false);
  return {
    planPaise: p.planPaise,
    discountPaise: p.discountPaise,
    finalPaise: p.finalPaise,
    couponCode: p.coupon?.code ?? null,
    method: p.method,
  };
}

/**
 * One month from the later of today and the paid-until date. Same rule for free and paid months.
 * `tenant` must be the locked row, so the date read is the one written.
 */
async function extendPlan(tx: Conn, tenant: Tenant, now: Date): Promise<string> {
  const today = indiaDay(now);
  const from = tenant.planPaidUntil !== null && tenant.planPaidUntil > today ? tenant.planPaidUntil : today;
  const [row] = await tx
    .update(tenants)
    .set({ planPaidUntil: sql`(${from}::date + interval '1 month')::date` })
    .where(eq(tenants.id, tenant.id))
    .returning({ paidUntil: tenants.planPaidUntil });
  if (!row?.paidUntil) throw new Error('plan not extended');
  return row.paidUntil;
}

function checkoutOf(keyId: string | null, orderId: string, amountPaise: number): PaymentOrder {
  return keyId === null ? { checkout: 'mock', orderId, amountPaise } : { checkout: 'razorpay', orderId, amountPaise, keyId };
}

/**
 * `POST /billing/subscribe`. The final amount is worked out first, so a free claim never needs the payment
 * provider. A price the cafe did not confirm is refused, so it re-quotes.
 */
export async function subscribe(db: Db, env: Env, tenant: Tenant, input: SubscribeRequest, now: Date): Promise<SubscribeResult> {
  if (tenant.status !== 'ACTIVE') throw new AppError('FORBIDDEN', SUSPENDED_TEXT);
  const quote = await price(db, tenant, input.couponCode, now, false);
  if (quote.finalPaise !== input.expectedFinalPaise) throw new AppError('CONFLICT', PRICE_CHANGED_TEXT);
  if (quote.method === 'NOT_ALLOWED') throw new AppError('VALIDATION_ERROR', NOT_ALLOWED_TEXT);
  if (quote.method === 'FREE') return claimFreeMonth(db, tenant.id, input, now);
  return startPayment(db, env, tenant.id, input, now);
}

async function claimFreeMonth(db: Db, tenantId: string, input: SubscribeRequest, now: Date): Promise<SubscribeResult> {
  return db.transaction(async (tx) => {
    const locked = await lockTenant(tx, tenantId);
    const p = await price(tx, locked, input.couponCode, now, true);
    if (p.finalPaise !== input.expectedFinalPaise || p.method !== 'FREE') throw new AppError('CONFLICT', PRICE_CHANGED_TEXT);
    const [order] = await tx
      .insert(paymentOrders)
      .values({ tenantId, couponId: p.coupon?.id ?? null, discountPaise: p.discountPaise, amountPaise: 0, status: 'PAID', paidAt: now })
      .returning({ id: paymentOrders.id });
    if (!order) throw new Error('payment order not created');
    if (p.coupon) await tx.insert(couponRedemptions).values({ couponId: p.coupon.id, tenantId, paymentOrderId: order.id });
    return { kind: 'extended', paidUntil: await extendPlan(tx, locked, now) };
  });
}

/**
 * The Razorpay order is created inside the cafe's transaction, so a row is committed only with its provider id:
 * a failed call rolls back and leaves no order or hold, and a double click waits on the cafe's lock, then reuses the order.
 */
async function startPayment(db: Db, env: Env, tenantId: string, input: SubscribeRequest, now: Date): Promise<SubscribeResult> {
  const { provider, keyId } = await payments(db, env);
  return db.transaction(async (tx): Promise<SubscribeResult> => {
    const locked = await lockTenant(tx, tenantId);
    const p = await price(tx, locked, input.couponCode, now, true);
    if (p.finalPaise !== input.expectedFinalPaise || p.method !== 'PAY') throw new AppError('CONFLICT', PRICE_CHANGED_TEXT);
    const sameCoupon = p.coupon ? eq(paymentOrders.couponId, p.coupon.id) : isNull(paymentOrders.couponId);
    // A Razorpay order stays payable until it is paid (Razorpay has no cancel or expiry), so this cafe's open order is reused.
    const [reusable] = await tx
      .select({ id: paymentOrders.id, providerOrderId: paymentOrders.providerOrderId })
      .from(paymentOrders)
      .where(
        and(
          eq(paymentOrders.tenantId, tenantId),
          eq(paymentOrders.status, 'CREATED'),
          isNotNull(paymentOrders.providerOrderId),
          eq(paymentOrders.amountPaise, p.finalPaise),
          sameCoupon,
        ),
      )
      .orderBy(desc(paymentOrders.createdAt))
      .limit(1);
    if (reusable?.providerOrderId) {
      return { kind: 'payment', order: checkoutOf(keyId, reusable.providerOrderId, p.finalPaise) };
    }
    const [row] = await tx
      .insert(paymentOrders)
      .values({ tenantId, couponId: p.coupon?.id ?? null, discountPaise: p.discountPaise, amountPaise: p.finalPaise })
      .returning({ id: paymentOrders.id });
    if (!row) throw new Error('payment order not created');
    let orderId: string;
    try {
      ({ orderId } = await withTimeout(provider.createOrder(p.finalPaise, row.id), RAZORPAY_TIMEOUT_MS));
    } catch {
      // Throwing rolls the transaction back: nothing was charged, and no order or hold is kept.
      throw new AppError('PAYMENT_UNAVAILABLE', 'We could not start the payment. Try again.');
    }
    await tx.update(paymentOrders).set({ providerOrderId: orderId }).where(eq(paymentOrders.id, row.id));
    return { kind: 'payment', order: checkoutOf(keyId, orderId, p.finalPaise) };
  });
}

/**
 * Record the coupon use when the paid order's money arrives. Only the webhook counts the use, and only when the total
 * limit still has room and this cafe has no use yet. Over the limit the money is kept, but no use is recorded: that
 * happens only when the limit was lowered after the order was made, since holds stop any other order from passing it.
 */
async function recordRedemption(tx: Conn, couponId: string, tenantId: string, orderId: string): Promise<void> {
  const [coupon] = await tx.select().from(coupons).where(eq(coupons.id, couponId)).for('update');
  if (!coupon) throw new Error('coupon not found');
  const [used] = await tx.select({ n: count() }).from(couponRedemptions).where(eq(couponRedemptions.couponId, couponId));
  const [own] = await tx
    .select({ n: count() })
    .from(couponRedemptions)
    .where(and(eq(couponRedemptions.couponId, couponId), eq(couponRedemptions.tenantId, tenantId)));
  if ((used?.n ?? 0) >= coupon.maxUses || (own?.n ?? 0) > 0) return;
  await tx.insert(couponRedemptions).values({ couponId, tenantId, paymentOrderId: orderId });
}

/**
 * Apply a signed "order paid" event. The order turns from CREATED to PAID once, however often the event arrives,
 * and the plan is extended only then. The coupon's dates and switch are not checked again: the cafe paid the price it saw.
 */
export async function handlePaymentWebhook(db: Db, env: Env, rawBody: string, signature: string): Promise<void> {
  const { provider } = await payments(db, env);
  let event: { type: string; orderId: string };
  try {
    event = await provider.parseWebhook(rawBody, signature);
  } catch {
    throw new AppError('SIGNATURE_INVALID', 'Signature check failed');
  }
  if (event.type !== 'order.paid' || !event.orderId) return;
  await markOrderPaid(db, event.orderId);
}

/** Turn a CREATED order PAID and extend the plan. Only the first call for an order changes anything. */
async function markOrderPaid(db: Db, providerOrderId: string): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ tenantId: paymentOrders.tenantId })
      .from(paymentOrders)
      .where(eq(paymentOrders.providerOrderId, providerOrderId));
    if (!found) return;
    const tenant = await lockTenant(tx, found.tenantId);
    const [order] = await tx
      .update(paymentOrders)
      .set({ status: 'PAID', paidAt: now })
      .where(and(eq(paymentOrders.providerOrderId, providerOrderId), eq(paymentOrders.status, 'CREATED')))
      .returning();
    if (!order) return;
    if (order.couponId) await recordRedemption(tx, order.couponId, tenant.id, order.id);
    await extendPlan(tx, tenant, now);
  });
}

/**
 * `POST /billing/verify`: the payment window's answer. The signature proves Razorpay gave it for this order, but a
 * payment can be authorised and not yet captured, so the plan is extended only when the order reads paid.
 * A wrong signature is a 400: a 401 would sign the cafe out of the dashboard.
 */
export async function verifyPayment(db: Db, env: Env, tenantId: string, input: VerifyPaymentRequest): Promise<VerifyPaymentResult> {
  const [order] = await db
    .select({ status: paymentOrders.status })
    .from(paymentOrders)
    .where(and(eq(paymentOrders.providerOrderId, input.orderId), eq(paymentOrders.tenantId, tenantId)));
  if (!order) throw new AppError('NOT_FOUND', 'Payment order not found');
  const { provider } = await payments(db, env);
  if (!(await provider.isCheckoutSignature(input.orderId, input.paymentId, input.signature))) {
    throw new AppError('VALIDATION_ERROR', 'Signature check failed');
  }
  if (order.status === 'PAID') return { status: 'paid' };
  let paid: boolean;
  try {
    paid = await withTimeout(provider.isOrderPaid(input.orderId), RAZORPAY_TIMEOUT_MS);
  } catch {
    console.warn('payment status check failed', 'razorpay');
    return { status: 'pending' };
  }
  if (!paid) return { status: 'pending' };
  await markOrderPaid(db, input.orderId);
  return { status: 'paid' };
}

export async function billingSummary(db: Conn, tenant: Tenant, now: Date): Promise<BillingSummary> {
  const pricing = await currentPricing(db);
  return {
    plan: { state: planState(tenant.planPaidUntil, now), paidUntil: tenant.planPaidUntil },
    planPaise: pricing.planPaise,
  };
}
