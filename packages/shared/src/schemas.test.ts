import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_STARTERS,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TEMPLATES,
  ERROR_CODES,
  ERROR_STATUS,
  LANGUAGES,
  adminPlatformConfigPatchSchema,
  analyticsQuerySchema,
  billingQuoteRequestSchema,
  billingQuoteSchema,
  campaignMessageSchema,
  completeSessionRequestSchema,
  consentInputSchema,
  couponCodeSchema,
  couponCreateSchema,
  couponPatchSchema,
  directoryQuerySchema,
  ownerCafePatchSchema,
  ownerGamePatchSchema,
  ownerRegisterRequestSchema,
  renderCampaign,
  roundResultSchema,
  startSessionRequestSchema,
  subscribeRequestSchema,
  templateFor,
  voucherSchema,
} from './index';

const voucher = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  code: 'AB2CD3',
  rewardTitle: 'Free chai',
  cafeName: 'Kulhad House',
  expiresAt: '2026-12-25T18:29:59.999Z',
  staffPinSet: true,
  cafeLanguage: 'en' as const,
};

describe('a voucher', () => {
  it('has the fields of its one status', () => {
    expect(voucherSchema.safeParse({ status: 'ACTIVE', ...voucher }).success).toBe(true);
    expect(voucherSchema.safeParse({ status: 'EXPIRED', ...voucher }).success).toBe(true);
    expect(voucherSchema.safeParse({ status: 'PIN_LOCKED', ...voucher }).success).toBe(false);
    expect(voucherSchema.safeParse({ status: 'PIN_LOCKED', ...voucher, pinLockedUntil: voucher.expiresAt }).success).toBe(true);
    expect(voucherSchema.safeParse({ status: 'REDEEMED', ...voucher }).success).toBe(false);
    expect(voucherSchema.safeParse({ status: 'REDEEMED', ...voucher, redeemedAt: voucher.expiresAt }).success).toBe(true);
    expect(voucherSchema.safeParse({ status: 'LOST', ...voucher }).success).toBe(false);
  });

  it('comes with a win only', () => {
    const base = { score: 90, highScoreToday: 95 };
    const won = { status: 'ACTIVE' as const, ...voucher };
    expect(roundResultSchema.safeParse({ outcome: 'WIN', ...base, voucher: won }).success).toBe(true);
    expect(roundResultSchema.safeParse({ outcome: 'WIN', ...base }).success).toBe(false);
    expect(roundResultSchema.safeParse({ outcome: 'SOLD_OUT', ...base }).success).toBe(true);
    expect(roundResultSchema.safeParse({ outcome: 'LOSS', ...base, nearMiss: true, consolationText: null }).success).toBe(true);
  });
});

describe('player requests', () => {
  const consent = { cafeMarketing: false, networkMarketing: false, ageConfirmed: true, textVersion: '2026-12-25.3' };

  it('lets a player consent without either marketing box, but never without the age line', () => {
    expect(consentInputSchema.safeParse(consent).success).toBe(true);
    expect(consentInputSchema.safeParse({ ...consent, ageConfirmed: false }).success).toBe(false);
    expect(consentInputSchema.safeParse({ ...consent, cafeMarketing: undefined }).success).toBe(false);
    expect(consentInputSchema.safeParse({ ...consent, textVersion: '' }).success).toBe(false);
  });

  it('takes a session start for a cafe and a game, and refuses extra fields such as a score', () => {
    expect(startSessionRequestSchema.safeParse({ slug: 'kulhad-house', gameId: 'perfect-pour' }).success).toBe(true);
    expect(startSessionRequestSchema.safeParse({ slug: 'kulhad-house', gameId: 'perfect-pour', score: 100 }).success).toBe(false);
    expect(completeSessionRequestSchema.safeParse({ sessionToken: 'token', telemetry: {} }).success).toBe(true);
    expect(completeSessionRequestSchema.safeParse({ sessionToken: 'token', telemetry: {}, score: 100 }).success).toBe(false);
  });

  it('fills in the directory query and refuses a silly page', () => {
    expect(directoryQuerySchema.parse({})).toEqual({ search: '', page: 1 });
    expect(directoryQuerySchema.parse({ page: '3', search: '  chai ' })).toEqual({ search: 'chai', page: 3 });
    expect(directoryQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(directoryQuerySchema.safeParse({ page: '501' }).success).toBe(false);
  });
});

describe('owner requests', () => {
  it('registers a cafe with a password of ten characters or more', () => {
    const request = { cafeName: 'Kulhad House', slug: 'kulhad-house', email: 'owner@example.com', password: 'x'.repeat(10) };
    expect(ownerRegisterRequestSchema.safeParse(request).success).toBe(true);
    expect(ownerRegisterRequestSchema.safeParse({ ...request, password: 'x'.repeat(9) }).success).toBe(false);
    expect(ownerRegisterRequestSchema.safeParse({ ...request, slug: 'admin' }).success).toBe(false);
  });

  it('needs at least one known field in a cafe or game change, and never a new address', () => {
    for (const schema of [ownerCafePatchSchema, ownerGamePatchSchema]) {
      expect(schema.safeParse({}).success).toBe(false);
    }
    expect(ownerCafePatchSchema.safeParse({ cityId: null }).success).toBe(true);
    expect(ownerCafePatchSchema.safeParse({ slug: 'other' }).success).toBe(false);
    expect(ownerCafePatchSchema.safeParse({ planTier: 'PRO' }).success).toBe(false);
    expect(ownerGamePatchSchema.safeParse({ dailyRedemptionLimit: 0 }).success).toBe(false);
    expect(ownerGamePatchSchema.safeParse({ maxWinsPerPlayerPerDay: 11 }).success).toBe(false);
    for (const voucherValidDays of [1, 30]) expect(ownerGamePatchSchema.safeParse({ voucherValidDays }).success).toBe(true);
    for (const voucherValidDays of [0, 31, 1.5]) expect(ownerGamePatchSchema.safeParse({ voucherValidDays }).success).toBe(false);
  });

  it('reads a quote request with an optional coupon and refuses unknown fields', () => {
    expect(billingQuoteRequestSchema.parse({ couponCode: '  chai10 ' })).toEqual({ couponCode: 'chai10' });
    expect(billingQuoteRequestSchema.parse({})).toEqual({});
    expect(billingQuoteRequestSchema.safeParse({ couponCode: 'x'.repeat(41) }).success).toBe(false);
    expect(billingQuoteRequestSchema.safeParse({ tier: 'PRO' }).success).toBe(false);
  });

  it('accepts only the three quote methods', () => {
    const quote = { planPaise: 49900, discountPaise: 0, finalPaise: 49900, couponCode: null };
    for (const method of ['PAY', 'FREE', 'NOT_ALLOWED']) {
      expect(billingQuoteSchema.safeParse({ ...quote, method }).success, method).toBe(true);
    }
    expect(billingQuoteSchema.safeParse({ ...quote, method: 'EXTENDED' }).success).toBe(false);
  });

  it('takes the expected final amount, which may be 0, and refuses unknown fields', () => {
    expect(subscribeRequestSchema.safeParse({ expectedFinalPaise: 0 }).success).toBe(true);
    expect(subscribeRequestSchema.safeParse({ couponCode: 'CHAI10', expectedFinalPaise: 44910 }).success).toBe(true);
    expect(subscribeRequestSchema.safeParse({}).success).toBe(false);
    expect(subscribeRequestSchema.safeParse({ expectedFinalPaise: 1, tier: 'PRO' }).success).toBe(false);
  });

  it('trims and upper-cases a coupon code, and rejects a bad one', () => {
    expect(couponCodeSchema.parse('  chai_10-x ')).toBe('CHAI_10-X');
    for (const code of ['ab', 'x'.repeat(41), 'chai 10', 'chai10!', 'chai.10', '']) {
      expect(couponCodeSchema.safeParse(code).success, code).toBe(false);
    }
  });

  it('creates a coupon with 1 to 100 percent off, a use limit of at least 1, and dates in order', () => {
    const create = { code: 'chai10', percentOff: 10, startsOn: null, expiresOn: '2027-01-31', maxUses: 100 };
    expect(couponCreateSchema.parse(create)).toEqual({ ...create, code: 'CHAI10' });
    expect(couponCreateSchema.safeParse({ ...create, percentOff: 0 }).success).toBe(false);
    expect(couponCreateSchema.safeParse({ ...create, percentOff: 101 }).success).toBe(false);
    expect(couponCreateSchema.safeParse({ ...create, maxUses: 0 }).success).toBe(false);
    expect(couponCreateSchema.safeParse({ ...create, expiresOn: '2027-13-01' }).success).toBe(false);
    expect(couponCreateSchema.safeParse({ ...create, startsOn: '2027-02-01' }).success).toBe(false);
    expect(couponCreateSchema.safeParse({ ...create, startsOn: '2027-01-31' }).success).toBe(true);
  });

  it('switches a coupon off and never back on', () => {
    expect(couponPatchSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(couponPatchSchema.safeParse({ isActive: true }).success).toBe(false);
  });

  it('reads the analytics period', () => {
    expect(analyticsQuerySchema.parse({})).toEqual({ days: 7 });
    expect(analyticsQuerySchema.parse({ days: '30' })).toEqual({ days: 30 });
    expect(analyticsQuerySchema.safeParse({ days: '2' }).success).toBe(false);
  });
});

describe('campaign copy', () => {
  it('turns line breaks and runs of spaces into one space, then checks the length', () => {
    expect(campaignMessageSchema.parse('  Chai at\n\nfive,\t  two for one ')).toBe('Chai at five, two for one');
    expect(campaignMessageSchema.safeParse('too\n\n\n\n\n\n\n\n\nshort').success).toBe(false);
    expect(campaignMessageSchema.safeParse('x'.repeat(501)).success).toBe(false);
  });

  it('names the cafe in every template subject and intro', () => {
    for (const template of Object.values(CAMPAIGN_TEMPLATES)) {
      expect(template.subject('Kulhad House')).toContain('Kulhad House');
      expect(template.intro('Kulhad House')).toContain('Kulhad House');
      expect(template.footer.trim()).not.toBe('');
    }
    expect(templateFor('hinglish')).toBe(CAMPAIGN_TEMPLATES.en);
  });

  it('renders the subject with the cafe name, the message once, and the stop link last on its own line', () => {
    const stopLink = 'https://app.phirse.in/privacy#token-abc';
    const message = 'Save $& {{1}} today at five.';
    const { subject, text } = renderCampaign('en', 'Kulhad {{2}} House', message, stopLink);
    expect(subject).toContain('Kulhad {{2}} House');
    expect(text.split(message)).toHaveLength(2);
    const lines = text.split('\n');
    expect(lines[lines.length - 1]).toBe(stopLink);
    expect(lines[lines.length - 2]).toBe(CAMPAIGN_TEMPLATES.en.footer);
  });

  it('offers starting texts in every language that the message rule accepts', () => {
    for (const language of LANGUAGES) {
      expect(CAMPAIGN_STARTERS[language].length).toBeGreaterThan(0);
      for (const starter of CAMPAIGN_STARTERS[language]) {
        expect(campaignMessageSchema.parse(starter.text), starter.label).toBe(starter.text);
      }
    }
  });
});

describe('platform settings', () => {
  it('lets the grievance officer be set and cleared, and refuses a broken address', () => {
    expect(adminPlatformConfigPatchSchema.safeParse({ grievanceName: '', grievanceEmail: '' }).success).toBe(true);
    expect(adminPlatformConfigPatchSchema.parse({ grievanceName: '  Officer ' }).grievanceName).toBe('Officer');
    expect(adminPlatformConfigPatchSchema.safeParse({ grievanceEmail: 'nobody' }).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ grievanceName: 'x'.repeat(81) }).success).toBe(false);
  });
});

describe('statuses and error codes', () => {
  it('lists each campaign state once', () => {
    expect(new Set(CAMPAIGN_STATUSES).size).toBe(CAMPAIGN_STATUSES.length);
  });

  it('gives every error code an HTTP error status', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of ERROR_CODES) {
      expect(ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(ERROR_STATUS[code]).toBeLessThan(600);
    }
  });
});
