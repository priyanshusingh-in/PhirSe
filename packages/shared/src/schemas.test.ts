import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_STARTERS,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TEMPLATES,
  ERROR_CODES,
  ERROR_STATUS,
  LANGUAGES,
  TOPUP_MAX_PAISE,
  TOPUP_MIN_PAISE,
  adminPlatformConfigPatchSchema,
  analyticsQuerySchema,
  campaignMessageSchema,
  directoryQuerySchema,
  ownerCafePatchSchema,
  ownerGamePatchSchema,
  ownerRegisterRequestSchema,
  renderCampaign,
  roundResultSchema,
  templateFor,
  topupRequestSchema,
  verifyOtpRequestSchema,
  voucherSchema,
} from './index';

const voucher = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  code: 'AB2CD3',
  rewardTitle: 'Free chai',
  cafeName: 'Kulhad House',
  expiresAt: '2026-12-25T18:29:59.999Z',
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
  const verify = {
    slug: 'kulhad-house',
    phone: '9876543210',
    code: '4821',
    consent: { cafeMarketing: false, networkMarketing: false, ageConfirmed: true, textVersion: '2026-12-25' },
  };

  it('lets a player in without either marketing box, but never without the age line', () => {
    expect(verifyOtpRequestSchema.safeParse(verify).success).toBe(true);
    expect(verifyOtpRequestSchema.safeParse({ ...verify, consent: { ...verify.consent, ageConfirmed: false } }).success).toBe(false);
    expect(verifyOtpRequestSchema.safeParse({ ...verify, consent: undefined }).success).toBe(false);
  });

  it('refuses extra fields, such as a score', () => {
    expect(verifyOtpRequestSchema.safeParse({ ...verify, score: 100 }).success).toBe(false);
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
    expect(ownerCafePatchSchema.safeParse({ walletBalancePaise: 1 }).success).toBe(false);
    expect(ownerGamePatchSchema.safeParse({ dailyRedemptionLimit: 0 }).success).toBe(false);
    expect(ownerGamePatchSchema.safeParse({ maxWinsPerPlayerPerDay: 11 }).success).toBe(false);
  });

  it('takes a top-up in whole rupees between the two limits', () => {
    expect(topupRequestSchema.safeParse({ amountPaise: TOPUP_MIN_PAISE }).success).toBe(true);
    expect(topupRequestSchema.safeParse({ amountPaise: TOPUP_MAX_PAISE }).success).toBe(true);
    for (const amountPaise of [TOPUP_MIN_PAISE - 100, TOPUP_MAX_PAISE + 100, TOPUP_MIN_PAISE + 1, -100, 10_000.5]) {
      expect(topupRequestSchema.safeParse({ amountPaise }).success, String(amountPaise)).toBe(false);
    }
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

  it('keeps both template variables away from the ends, and tells the reader how to stop', () => {
    for (const template of Object.values(CAMPAIGN_TEMPLATES)) {
      expect(template.body.startsWith('{{')).toBe(false);
      expect(template.body.endsWith('}}')).toBe(false);
      expect(template.body).toContain('{{1}}');
      expect(template.body).toContain('{{2}}');
      expect(template.body).toContain('STOP');
    }
  });

  it('fills the template once, leaving dollar signs and braces in the text alone', () => {
    expect(templateFor('hinglish')).toBe(CAMPAIGN_TEMPLATES.en);
    const text = renderCampaign('en', 'Kulhad {{2}} House', 'Save $& {{1}} today at five.');
    expect(text).toContain('Hello from Kulhad {{2}} House! Save $& {{1}} today at five.');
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
