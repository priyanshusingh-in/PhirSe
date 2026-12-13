import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ERROR_STATUS,
  errorBodySchema,
  platformStatusSchema,
  adminMeResponseSchema,
  adminLoginRequestSchema,
  adminEnrolStartRequestSchema,
  adminEnrolStartResponseSchema,
  adminEnrolConfirmRequestSchema,
  adminEnrolConfirmResponseSchema,
  adminLoginResponseSchema,
  adminPlatformConfigSchema,
  adminPlatformConfigPatchSchema,
  pricingInputSchema,
  pricingVersionSchema,
  pricingListResponseSchema,
  adminOverviewSchema,
} from './index';

describe('error contract', () => {
  it('has a status for every code', () => {
    for (const code of ERROR_CODES) expect(ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
  });

  it('rejects an unknown code', () => {
    expect(errorBodySchema.safeParse({ code: 'NOPE', message: 'x' }).success).toBe(false);
  });

  it('maps UNAUTHENTICATED to 401', () => {
    expect(ERROR_CODES).toContain('UNAUTHENTICATED');
    expect(ERROR_STATUS.UNAUTHENTICATED).toBe(401);
  });
});

describe('platform status contract', () => {
  const coming = { headline: 'Soon', subtext: 'Back shortly' };

  it('accepts a live platform with no extra fields needed', () => {
    expect(platformStatusSchema.safeParse({ isLive: true }).success).toBe(true);
  });

  it('requires both Coming Soon texts and a support email when not live', () => {
    const body = { isLive: false, comingSoon: { player: coming, partner: coming, supportEmail: 'help@phirse.in' } };
    expect(platformStatusSchema.safeParse(body).success).toBe(true);
    expect(platformStatusSchema.safeParse({ isLive: false }).success).toBe(false);
    expect(
      platformStatusSchema.safeParse({ isLive: false, comingSoon: { player: coming, supportEmail: 'help@phirse.in' } }).success,
    ).toBe(false);
  });
});

describe('admin me contract', () => {
  it('accepts a valid admin body', () => {
    expect(adminMeResponseSchema.safeParse({ admin: { id: '550e8400-e29b-41d4-a716-446655440000', email: 'a@b.in' } }).success).toBe(true);
  });

  it('rejects a body with no id', () => {
    expect(adminMeResponseSchema.safeParse({ admin: { email: 'a@b.in' } }).success).toBe(false);
  });

  it('rejects a non-UUID id', () => {
    expect(adminMeResponseSchema.safeParse({ admin: { id: 'not-a-uuid', email: 'a@b.in' } }).success).toBe(false);
  });
});

describe('platform status contract', () => {
  const coming = { headline: 'Soon', subtext: 'Back shortly' };

  it('accepts a live platform with no extra fields needed', () => {
    expect(platformStatusSchema.safeParse({ isLive: true }).success).toBe(true);
  });

  it('requires both Coming Soon texts and a support email when not live', () => {
    const body = { isLive: false, comingSoon: { player: coming, partner: coming, supportEmail: 'help@phirse.in' } };
    expect(platformStatusSchema.safeParse(body).success).toBe(true);
    expect(platformStatusSchema.safeParse({ isLive: false }).success).toBe(false);
    expect(
      platformStatusSchema.safeParse({ isLive: false, comingSoon: { player: coming, supportEmail: 'help@phirse.in' } }).success,
    ).toBe(false);
  });
});

describe('admin auth contracts', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const admin = { id, email: 'admin@example.com' };

  it('maps the new error codes to their statuses', () => {
    expect(ERROR_CODES).toContain('INVALID_CREDENTIALS');
    expect(ERROR_CODES).toContain('TOTP_REQUIRED');
    expect(ERROR_CODES).toContain('TOTP_ENROLMENT_REQUIRED');
    expect(ERROR_CODES).toContain('CONFLICT');
    expect(ERROR_CODES).toContain('RATE_LIMITED');
    expect(ERROR_STATUS.INVALID_CREDENTIALS).toBe(401);
    expect(ERROR_STATUS.TOTP_REQUIRED).toBe(401);
    expect(ERROR_STATUS.TOTP_ENROLMENT_REQUIRED).toBe(403);
    expect(ERROR_STATUS.CONFLICT).toBe(409);
    expect(ERROR_STATUS.RATE_LIMITED).toBe(429);
  });

  it('accepts a login body and trims the email', () => {
    const parsed = adminLoginRequestSchema.parse({ email: '  Admin@Example.com ', password: 'secret', code: '123456' });
    expect(parsed.email).toBe('Admin@Example.com');
    expect(adminLoginRequestSchema.safeParse({ email: 'a@b.in', password: 'secret' }).success).toBe(true);
  });

  it('rejects a login body with a missing email or an empty password', () => {
    expect(adminLoginRequestSchema.safeParse({ password: 'secret' }).success).toBe(false);
    expect(adminLoginRequestSchema.safeParse({ email: 'a@b.in' }).success).toBe(false);
    expect(adminLoginRequestSchema.safeParse({ email: 'a@b.in', password: '' }).success).toBe(false);
    expect(adminLoginRequestSchema.safeParse({ email: 'a@b.in', password: 'secret', code: '' }).success).toBe(false);
  });

  it('accepts and checks the enrol start shapes', () => {
    expect(adminEnrolStartRequestSchema.safeParse({ email: 'a@b.in', password: 'secret' }).success).toBe(true);
    expect(adminEnrolStartRequestSchema.safeParse({ email: 'a@b.in' }).success).toBe(false);
    expect(adminEnrolStartRequestSchema.safeParse({ email: 'a@b.in', password: '' }).success).toBe(false);
    expect(adminEnrolStartResponseSchema.safeParse({ secret: 'ABCDEF', otpauthUri: 'otpauth://totp/x' }).success).toBe(true);
    expect(adminEnrolStartResponseSchema.safeParse({ secret: 'ABCDEF' }).success).toBe(false);
  });

  it('accepts a six-digit confirm code and rejects five and seven digits or no code', () => {
    const base = { email: 'a@b.in', password: 'secret' };
    expect(adminEnrolConfirmRequestSchema.safeParse({ ...base, code: '123456' }).success).toBe(true);
    expect(adminEnrolConfirmRequestSchema.safeParse({ ...base, code: '12345' }).success).toBe(false);
    expect(adminEnrolConfirmRequestSchema.safeParse({ ...base, code: '1234567' }).success).toBe(false);
    expect(adminEnrolConfirmRequestSchema.safeParse({ ...base, code: '' }).success).toBe(false);
    expect(adminEnrolConfirmRequestSchema.safeParse({ email: 'a@b.in', password: '', code: '123456' }).success).toBe(false);
    expect(adminEnrolConfirmRequestSchema.safeParse(base).success).toBe(false);
  });

  it('accepts exactly ten recovery codes and rejects nine or eleven', () => {
    expect(adminEnrolConfirmResponseSchema.safeParse({ admin, recoveryCodes: Array.from({ length: 10 }, () => 'ABCDE-FGHIJ') }).success).toBe(true);
    expect(adminEnrolConfirmResponseSchema.safeParse({ admin, recoveryCodes: Array.from({ length: 9 }, () => 'ABCDE-FGHIJ') }).success).toBe(false);
    expect(adminEnrolConfirmResponseSchema.safeParse({ admin, recoveryCodes: Array.from({ length: 11 }, () => 'ABCDE-FGHIJ') }).success).toBe(false);
    expect(adminEnrolConfirmResponseSchema.safeParse({ admin }).success).toBe(false);
    expect(adminEnrolConfirmResponseSchema.safeParse({ admin: { email: 'a@b.in' }, recoveryCodes: Array.from({ length: 10 }, () => 'x') }).success).toBe(false);
  });

  it('checks the login response shape', () => {
    expect(adminLoginResponseSchema.safeParse({ admin }).success).toBe(true);
    expect(adminLoginResponseSchema.safeParse({}).success).toBe(false);
  });
});

describe('admin platform contracts', () => {
  const configBody = {
    isPlatformLive: false,
    playerComingSoonHeadline: 'Launching shortly',
    playerComingSoonSubtext: 'PhirSe is almost ready.',
    partnerComingSoonHeadline: 'Partner portal launching soon',
    partnerComingSoonSubtext: 'We are getting ready for cafes.',
    supportEmail: 'help@phirse.in',
    updatedAt: '2026-12-13T10:00:00.000Z',
    updatedByAdminId: null,
  };

  const pricingInput = {
    basePlanPaise: 99900,
    proPlanPaise: 199900,
    baseOtpQuota: 500,
    proOtpQuota: 2000,
    otpOveragePaise: 150,
    whatsappMarketingPaise: 80,
  };

  const pricingVersion = {
    ...pricingInput,
    id: '550e8400-e29b-41d4-a716-446655440000',
    configuredByAdminId: '550e8400-e29b-41d4-a716-446655440001',
    activeFrom: '2026-12-13T10:00:00.000Z',
  };

  const overviewBody = {
    isPlatformLive: false,
    readiness: { pricingConfigured: false, secretsConfigured: [] },
    kpis: {
      activeTenants: 0,
      suspendedTenants: 0,
      players: 0,
      gameSessionsCompleted: 0,
      vouchersIssued: 0,
      vouchersRedeemed: 0,
      otpVerifiedLast30Days: 0,
    },
  };

  it('maps PRICING_NOT_CONFIGURED to 409', () => {
    expect(ERROR_CODES).toContain('PRICING_NOT_CONFIGURED');
    expect(ERROR_STATUS.PRICING_NOT_CONFIGURED).toBe(409);
  });

  it('accepts the platform config response and rejects a missing field', () => {
    expect(adminPlatformConfigSchema.safeParse(configBody).success).toBe(true);
    expect(adminPlatformConfigSchema.safeParse({ ...configBody, supportEmail: undefined }).success).toBe(false);
    expect(adminPlatformConfigSchema.safeParse({ ...configBody, updatedByAdminId: 5 }).success).toBe(false);
  });

  it('accepts each patch field alone and all together, and trims whitespace', () => {
    expect(adminPlatformConfigPatchSchema.safeParse({ isPlatformLive: true }).success).toBe(true);
    expect(adminPlatformConfigPatchSchema.safeParse({ playerComingSoonHeadline: 'Hi' }).success).toBe(true);
    expect(adminPlatformConfigPatchSchema.safeParse({ playerComingSoonSubtext: 'Hi' }).success).toBe(true);
    expect(adminPlatformConfigPatchSchema.safeParse({ partnerComingSoonHeadline: 'Hi' }).success).toBe(true);
    expect(adminPlatformConfigPatchSchema.safeParse({ partnerComingSoonSubtext: 'Hi' }).success).toBe(true);
    expect(adminPlatformConfigPatchSchema.safeParse({ supportEmail: 'help@phirse.in' }).success).toBe(true);
    expect(
      adminPlatformConfigPatchSchema.safeParse({ isPlatformLive: false, ...pricingInputlessText() }).success,
    ).toBe(true);
    const all = adminPlatformConfigPatchSchema.parse({
      isPlatformLive: true,
      playerComingSoonHeadline: '  Opening soon  ',
      playerComingSoonSubtext: '  Back shortly  ',
      partnerComingSoonHeadline: '  Partners soon  ',
      partnerComingSoonSubtext: '  Cafes shortly  ',
      supportEmail: '  help@phirse.in  ',
    });
    expect(all.playerComingSoonHeadline).toBe('Opening soon');
    expect(all.supportEmail).toBe('help@phirse.in');
  });

  it('rejects an empty patch, an unknown key, bad lengths, a bad email and a non-boolean switch', () => {
    expect(adminPlatformConfigPatchSchema.safeParse({}).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ nope: 1 }).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ playerComingSoonHeadline: '' }).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ playerComingSoonHeadline: 'x'.repeat(81) }).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ playerComingSoonSubtext: 'x'.repeat(241) }).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ supportEmail: 'not-an-email' }).success).toBe(false);
    expect(adminPlatformConfigPatchSchema.safeParse({ isPlatformLive: 'yes' }).success).toBe(false);
  });

  it('accepts the pricing input and rejects zero, negative, fractional, oversized, string and missing values', () => {
    expect(pricingInputSchema.safeParse(pricingInput).success).toBe(true);
    for (const key of Object.keys(pricingInput) as (keyof typeof pricingInput)[]) {
      for (const bad of [0, -1, 1.5, 2_000_000_001, '100']) {
        expect(pricingInputSchema.safeParse({ ...pricingInput, [key]: bad }).success, `${key}=${String(bad)}`).toBe(false);
      }
      expect(pricingInputSchema.safeParse({ ...pricingInput, [key]: undefined }).success, `missing ${key}`).toBe(false);
    }
    expect(pricingInputSchema.safeParse({ ...pricingInput, extra: 1 }).success).toBe(false);
  });

  it('accepts a pricing version and list, and rejects a missing field', () => {
    expect(pricingVersionSchema.safeParse(pricingVersion).success).toBe(true);
    expect(pricingVersionSchema.safeParse({ ...pricingVersion, activeFrom: undefined }).success).toBe(false);
    expect(pricingListResponseSchema.safeParse({ versions: [pricingVersion] }).success).toBe(true);
    expect(pricingListResponseSchema.safeParse({ versions: [{}] }).success).toBe(false);
    expect(pricingListResponseSchema.safeParse({}).success).toBe(false);
  });

  it('accepts the overview and rejects a missing kpi or a negative count', () => {
    expect(adminOverviewSchema.safeParse(overviewBody).success).toBe(true);
    expect(adminOverviewSchema.safeParse({ ...overviewBody, readiness: { pricingConfigured: false } }).success).toBe(false);
    const negative = { ...overviewBody, kpis: { ...overviewBody.kpis, players: -1 } };
    expect(adminOverviewSchema.safeParse(negative).success).toBe(false);
    expect(adminOverviewSchema.safeParse({ ...overviewBody, isPlatformLive: 'yes' }).success).toBe(false);
  });
});

function pricingInputlessText() {
  return {
    playerComingSoonHeadline: 'A',
    playerComingSoonSubtext: 'B',
    partnerComingSoonHeadline: 'C',
    partnerComingSoonSubtext: 'D',
    supportEmail: 'help@phirse.in',
  };
}
