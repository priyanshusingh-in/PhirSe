import { describe, expect, it } from 'vitest';
import {
  COUPON_PROBLEM_TEXT,
  couponProblem,
  daysLeft,
  discountPaise,
  normalizeCouponCode,
  paymentMethod,
  type CouponRule,
} from './coupons';

const TODAY = '2026-06-15';
const OPEN: CouponRule = { percentOff: 10, startsOn: null, expiresOn: '2026-12-31', maxUses: 3, isActive: true };

describe('discountPaise', () => {
  it('takes nothing off at 0% and everything off at 100%', () => {
    expect(discountPaise(99_900, 0)).toBe(0);
    expect(discountPaise(99_900, 100)).toBe(99_900);
  });

  it('rounds the discount down, so the cafe never gets more off than the percentage', () => {
    expect(discountPaise(99_901, 33)).toBe(32_967); // 32967.33
    expect(discountPaise(1, 50)).toBe(0);
    expect(discountPaise(199, 50)).toBe(99); // 99.5
  });

  it('gives a free plan no discount to take', () => {
    expect(discountPaise(0, 50)).toBe(0);
  });
});

describe('paymentMethod', () => {
  it('pays through Razorpay at Rs 1 or more', () => {
    expect(paymentMethod(100, 365)).toBe('PAY');
    expect(paymentMethod(99_900, 0)).toBe('PAY');
  });

  it('claims a free month below Rs 1 when the plan has 7 days or fewer left, and refuses otherwise', () => {
    expect(paymentMethod(0, 7)).toBe('FREE');
    expect(paymentMethod(99, 0)).toBe('FREE');
    expect(paymentMethod(0, 8)).toBe('NOT_ALLOWED');
    expect(paymentMethod(1, 30)).toBe('NOT_ALLOWED');
  });
});

describe('daysLeft', () => {
  it('counts whole India days from today to the paid-until date', () => {
    expect(daysLeft('2026-06-22', TODAY)).toBe(7);
    expect(daysLeft('2026-06-23', TODAY)).toBe(8);
    expect(daysLeft(TODAY, TODAY)).toBe(0);
  });

  it('counts an unpaid, lapsed or grace-period plan as 0 days left', () => {
    expect(daysLeft(null, TODAY)).toBe(0);
    expect(daysLeft('2026-06-01', TODAY)).toBe(0);
  });
});

describe('COUPON_PROBLEM_TEXT', () => {
  it('gives one generic reply for every reason a coupon cannot be used, so codes are not revealed', () => {
    const generic = ['UNKNOWN', 'SWITCHED_OFF', 'NOT_STARTED', 'EXPIRED', 'USED_UP'] as const;
    expect(new Set(generic.map((reason) => COUPON_PROBLEM_TEXT[reason])).size).toBe(1);
    expect(COUPON_PROBLEM_TEXT.ALREADY_USED).not.toBe(COUPON_PROBLEM_TEXT.UNKNOWN);
  });
});

describe('couponProblem', () => {
  it('accepts an active coupon inside its dates with a use left', () => {
    expect(couponProblem(OPEN, TODAY, 2, false, false)).toBeNull();
  });

  it('gives the reason a coupon cannot be used', () => {
    expect(couponProblem({ ...OPEN, isActive: false }, TODAY, 0, false, false)).toBe('SWITCHED_OFF');
    expect(couponProblem({ ...OPEN, startsOn: '2026-06-16' }, TODAY, 0, false, false)).toBe('NOT_STARTED');
    expect(couponProblem({ ...OPEN, expiresOn: '2026-06-14' }, TODAY, 0, false, false)).toBe('EXPIRED');
    expect(couponProblem(OPEN, TODAY, 3, false, false)).toBe('USED_UP');
    expect(couponProblem(OPEN, TODAY, 1, true, false)).toBe('ALREADY_USED');
    expect(couponProblem(OPEN, TODAY, 1, false, true)).toBe('OPEN_ORDER');
  });

  it('includes both ends of the start and expiry dates', () => {
    expect(couponProblem({ ...OPEN, startsOn: TODAY }, TODAY, 0, false, false)).toBeNull();
    expect(couponProblem({ ...OPEN, expiresOn: TODAY }, TODAY, 0, false, false)).toBeNull();
  });

  it('checks the reasons in a fixed order: switched off before dates, dates before limits', () => {
    expect(couponProblem({ ...OPEN, isActive: false, expiresOn: '2026-01-01' }, TODAY, 9, true, false)).toBe('SWITCHED_OFF');
    expect(couponProblem({ ...OPEN, expiresOn: '2026-01-01' }, TODAY, 9, true, false)).toBe('EXPIRED');
  });
});

describe('normalizeCouponCode', () => {
  it('trims and upper-cases, so chai10 and CHAI10 are one coupon', () => {
    expect(normalizeCouponCode('  chai10 ')).toBe('CHAI10');
    expect(normalizeCouponCode('')).toBe('');
  });
});
