import { FREE_CLAIM_MAX_DAYS_LEFT, MIN_RAZORPAY_PAISE } from '@phirse/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The coupon fields the rules read. */
export interface CouponRule {
  percentOff: number;
  startsOn: string | null;
  expiresOn: string;
  maxUses: number;
  isActive: boolean;
}

export type CouponProblem = 'UNKNOWN' | 'SWITCHED_OFF' | 'NOT_STARTED' | 'EXPIRED' | 'USED_UP' | 'ALREADY_USED' | 'OPEN_ORDER';

const UNUSABLE_TEXT = 'That coupon cannot be used';

/**
 * What a cafe is told when its coupon cannot be used. Unknown, expired, not started, switched off and used up all read the
 * same, so the reply does not reveal which codes exist or how many uses are left. A cafe's own earlier use may be named.
 */
export const COUPON_PROBLEM_TEXT: Record<CouponProblem, string> = {
  UNKNOWN: UNUSABLE_TEXT,
  SWITCHED_OFF: UNUSABLE_TEXT,
  NOT_STARTED: UNUSABLE_TEXT,
  EXPIRED: UNUSABLE_TEXT,
  USED_UP: UNUSABLE_TEXT,
  ALREADY_USED: 'Your cafe has already used that coupon',
  OPEN_ORDER: 'Your cafe already has an unpaid order with that coupon at another price. Contact support to settle it.',
};

export const PRICE_CHANGED_TEXT = 'Your plan or the price changed. Check the total again.';
export const NOT_ALLOWED_TEXT = `A discount that brings the price below Rs 1 can be claimed only when ${String(FREE_CLAIM_MAX_DAYS_LEFT)} days or fewer are left on the plan`;

/** Codes are typed in any case and stored upper case. */
export const normalizeCouponCode = (code: string): string => code.trim().toUpperCase();

/**
 * Why the coupon cannot be used on `today` (India day), or null. `uses` counts every use that holds the coupon.
 * A cafe may hold one open order with the coupon at a time, so a second one at another price is refused.
 */
export function couponProblem(
  coupon: CouponRule,
  today: string,
  uses: number,
  cafeHasUsed: boolean,
  cafeHasOpenOrder: boolean,
): CouponProblem | null {
  if (!coupon.isActive) return 'SWITCHED_OFF';
  if (coupon.startsOn !== null && today < coupon.startsOn) return 'NOT_STARTED';
  if (today > coupon.expiresOn) return 'EXPIRED';
  if (cafeHasUsed) return 'ALREADY_USED';
  if (cafeHasOpenOrder) return 'OPEN_ORDER';
  if (uses >= coupon.maxUses) return 'USED_UP';
  return null;
}

/** Rounded down, so the cafe never gets more than the percentage off. */
export const discountPaise = (planPaise: number, percentOff: number): number => Math.floor((planPaise * percentOff) / 100);

/** Whole days from `today` to the paid-until date. An unpaid, lapsed or ending-today plan has 0. */
export function daysLeft(paidUntil: string | null, today: string): number {
  if (paidUntil === null) return 0;
  return Math.max(0, Math.round((Date.parse(paidUntil) - Date.parse(today)) / DAY_MS));
}

export type PaymentMethod = 'PAY' | 'FREE' | 'NOT_ALLOWED';

/** Razorpay takes at least Rs 1. Below that, the month is free only when the plan has few days left. */
export function paymentMethod(finalPaise: number, leftDays: number): PaymentMethod {
  if (finalPaise >= MIN_RAZORPAY_PAISE) return 'PAY';
  return leftDays <= FREE_CLAIM_MAX_DAYS_LEFT ? 'FREE' : 'NOT_ALLOWED';
}
