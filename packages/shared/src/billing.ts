import { z } from 'zod';
import { planStateSchema, planTierSchema } from './states';

export const LEDGER_ENTRY_TYPES = [
  'CREDIT_TOPUP',
  'DEBIT_OTP_OVERAGE',
  'DEBIT_CAMPAIGN_HOLD',
  'REFUND_FAILED_DELIVERY',
  'ADMIN_ADJUSTMENT',
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

/** One line of the wallet. `amountPaise` is positive for money in and negative for money out. */
export const ledgerEntrySchema = z.object({
  id: z.uuid(),
  entryType: z.enum(LEDGER_ENTRY_TYPES),
  amountPaise: z.int(),
  balanceAfterPaise: z.int(),
  createdAt: z.string(),
});
export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;

/** `GET /v1/owner/billing` */
export const billingSummarySchema = z.object({
  walletBalancePaise: z.int(),
  plan: z.object({ tier: planTierSchema, state: planStateSchema, paidUntil: z.string().nullable() }),
  prices: z.object({
    basePlanPaise: z.int(),
    proPlanPaise: z.int(),
    baseOtpQuota: z.int(),
    proOtpQuota: z.int(),
    otpOveragePaise: z.int(),
    whatsappMarketingPaise: z.int(),
  }),
  /** This calendar month, India time. */
  otp: z.object({ quota: z.int(), used: z.int(), overageChargedPaise: z.int() }),
  /** Newest first, at most 50. */
  ledger: z.array(ledgerEntrySchema),
});
export type BillingSummary = z.infer<typeof billingSummarySchema>;

/** 100 to 1,00,000 rupees, in whole rupees. */
export const TOPUP_MIN_PAISE = 10_000;
export const TOPUP_MAX_PAISE = 10_000_000;
export const topupRequestSchema = z.strictObject({
  amountPaise: z.int().min(TOPUP_MIN_PAISE).max(TOPUP_MAX_PAISE).multipleOf(100),
});
export type TopupRequest = z.infer<typeof topupRequestSchema>;

export const subscribeRequestSchema = z.strictObject({ tier: planTierSchema });
export type SubscribeRequest = z.infer<typeof subscribeRequestSchema>;

/** What the dashboard needs to open the payment window. `mock` exists only where providers are mocked. */
export const paymentOrderSchema = z.discriminatedUnion('checkout', [
  z.object({ checkout: z.literal('razorpay'), orderId: z.string(), amountPaise: z.int(), keyId: z.string() }),
  z.object({ checkout: z.literal('mock'), orderId: z.string(), amountPaise: z.int() }),
]);
export type PaymentOrder = z.infer<typeof paymentOrderSchema>;
