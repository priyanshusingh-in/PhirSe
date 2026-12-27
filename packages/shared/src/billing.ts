import { z } from 'zod';
import { planStateSchema } from './states';

/** Razorpay cannot take less than 1 rupee. A smaller final amount is free or not allowed. */
export const MIN_RAZORPAY_PAISE = 100;
/** A free month can be claimed only when the plan has this many days left or fewer. */
export const FREE_CLAIM_MAX_DAYS_LEFT = 7;

/** `GET /v1/owner/billing` */
export const billingSummarySchema = z.object({
  plan: z.object({ state: planStateSchema, paidUntil: z.string().nullable() }),
  planPaise: z.int().min(0),
});
export type BillingSummary = z.infer<typeof billingSummarySchema>;

/** `POST /v1/owner/billing/quote`: the price with an optional coupon, before anything is charged. */
export const billingQuoteRequestSchema = z.strictObject({ couponCode: z.string().trim().max(40).optional() });
export type BillingQuoteRequest = z.infer<typeof billingQuoteRequestSchema>;

/**
 * `PAY`: `finalPaise` is at least `MIN_RAZORPAY_PAISE`, so Razorpay takes it.
 * `FREE`: `finalPaise` is below it and the plan has at most `FREE_CLAIM_MAX_DAYS_LEFT` days left, so one month is claimed.
 * `NOT_ALLOWED`: `finalPaise` is below it and the plan has more days left than that.
 */
export const billingQuoteSchema = z.object({
  planPaise: z.int().min(0),
  discountPaise: z.int().min(0),
  finalPaise: z.int().min(0),
  couponCode: z.string().nullable(),
  method: z.enum(['PAY', 'FREE', 'NOT_ALLOWED']),
});
export type BillingQuote = z.infer<typeof billingQuoteSchema>;

/** `POST /v1/owner/billing/subscribe`. The server refuses when the final amount is not `expectedFinalPaise`. */
export const subscribeRequestSchema = z.strictObject({
  couponCode: z.string().trim().max(40).optional(),
  expectedFinalPaise: z.int().min(0),
});
export type SubscribeRequest = z.infer<typeof subscribeRequestSchema>;

/** What the dashboard needs to open the payment window. `mock` exists only where providers are mocked. */
export const paymentOrderSchema = z.discriminatedUnion('checkout', [
  z.object({ checkout: z.literal('razorpay'), orderId: z.string(), amountPaise: z.int(), keyId: z.string() }),
  z.object({ checkout: z.literal('mock'), orderId: z.string(), amountPaise: z.int() }),
]);
export type PaymentOrder = z.infer<typeof paymentOrderSchema>;

/** `POST /v1/owner/billing/verify`: what Razorpay's payment window hands back after a payment. */
export const verifyPaymentRequestSchema = z.strictObject({
  orderId: z.string().min(1).max(64),
  paymentId: z.string().min(1).max(64),
  signature: z.string().min(1).max(128),
});
export type VerifyPaymentRequest = z.infer<typeof verifyPaymentRequestSchema>;

/** `paid`: the plan is extended. `pending`: Razorpay has not captured the money yet, so the webhook finishes it. */
export const verifyPaymentResultSchema = z.object({ status: z.enum(['paid', 'pending']) });
export type VerifyPaymentResult = z.infer<typeof verifyPaymentResultSchema>;

/** A payment to make, or a free month that was already added to the plan. */
export const subscribeResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('payment'), order: paymentOrderSchema }),
  z.object({ kind: z.literal('extended'), paidUntil: z.string() }),
]);
export type SubscribeResult = z.infer<typeof subscribeResultSchema>;
