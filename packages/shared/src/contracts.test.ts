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
  SECRET_NAMES,
  putSecretRequestSchema,
  integrationSecretSchema,
  secretsListResponseSchema,
  SARVAM_MODELS,
  sarvamSettingsSchema,
  sarvamSettingsPatchSchema,
  TEST_FAILURE_REASONS,
  integrationTestResultSchema,
  gameIdSchema,
  defaultConfigSchema,
  gameSchema,
  createGameRequestSchema,
  gamePatchSchema,
  gamesListResponseSchema,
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
    grievanceName: '',
    grievanceEmail: '',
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

describe('admin integrations contract', () => {
  const configured = { keyName: 'SARVAM_API_KEY', configured: true, maskedHint: '••••abcd', updatedAt: '2026-12-14T00:00:00.000Z' };
  const unconfigured = { keyName: 'META_WABA_TOKEN', configured: false, maskedHint: null, updatedAt: null };

  it('maps SECRET_NOT_CONFIGURED to 409', () => {
    expect(ERROR_CODES).toContain('SECRET_NOT_CONFIGURED');
    expect(ERROR_STATUS.SECRET_NOT_CONFIGURED).toBe(409);
  });

  it('lists the six secret names in order', () => {
    expect(SECRET_NAMES).toEqual([
      'SARVAM_API_KEY',
      'META_WABA_TOKEN',
      'META_APP_SECRET',
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
    ]);
  });

  it('accepts each secret name with a 16-character value and trims it', () => {
    for (const keyName of SECRET_NAMES) {
      const parsed = putSecretRequestSchema.safeParse({ keyName, value: '  abcdefghijklmnop  ' });
      expect(parsed.success, keyName).toBe(true);
      if (parsed.success) expect(parsed.data.value).toBe('abcdefghijklmnop');
    }
    expect(putSecretRequestSchema.safeParse({ keyName: 'SARVAM_API_KEY', value: 'a'.repeat(8) }).success).toBe(true);
    expect(putSecretRequestSchema.safeParse({ keyName: 'SARVAM_API_KEY', value: 'a'.repeat(2048) }).success).toBe(true);
  });

  it('rejects short, long, whitespace-bearing, unknown and extra-key secret bodies', () => {
    const base = { keyName: 'SARVAM_API_KEY', value: 'abcdefghijklmnop' };
    expect(putSecretRequestSchema.safeParse({ ...base, value: 'a'.repeat(7) }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ ...base, value: 'a'.repeat(2049) }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ ...base, value: 'abcd efghijklmnop' }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ ...base, value: 'abcd\tefghijklmnop' }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ ...base, value: 'abcd\nefghijklmnop' }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ ...base, keyName: 'OTHER_KEY' }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ keyName: 'SARVAM_API_KEY' }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ value: base.value }).success).toBe(false);
    expect(putSecretRequestSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });

  it('accepts configured and unconfigured list items and rejects mismatched hints', () => {
    expect(integrationSecretSchema.safeParse(configured).success).toBe(true);
    expect(integrationSecretSchema.safeParse(unconfigured).success).toBe(true);
    expect(secretsListResponseSchema.safeParse({ secrets: [configured, unconfigured] }).success).toBe(true);
    expect(secretsListResponseSchema.safeParse({ secrets: [{ ...configured, maskedHint: null }] }).success).toBe(false);
    expect(secretsListResponseSchema.safeParse({ secrets: [{ ...unconfigured, maskedHint: '••••abcd' }] }).success).toBe(false);
    expect(secretsListResponseSchema.safeParse({ secrets: [{}] }).success).toBe(false);
    expect(secretsListResponseSchema.safeParse({}).success).toBe(false);
  });

  it('accepts the Sarvam settings response and rejects bad values', () => {
    const settings = { model: SARVAM_MODELS[0], dailyLimitPerTenant: 20, enabled: false };
    expect(sarvamSettingsSchema.safeParse(settings).success).toBe(true);
    expect(sarvamSettingsSchema.safeParse({ ...settings, model: 'other' }).success).toBe(false);
    expect(sarvamSettingsSchema.safeParse({ ...settings, dailyLimitPerTenant: 0 }).success).toBe(false);
    expect(sarvamSettingsSchema.safeParse({ ...settings, dailyLimitPerTenant: 1001 }).success).toBe(false);
    expect(sarvamSettingsSchema.safeParse({ ...settings, enabled: undefined }).success).toBe(false);
  });

  it('accepts each Sarvam patch field alone and rejects empty, unknown and bad values', () => {
    expect(sarvamSettingsPatchSchema.safeParse({ model: SARVAM_MODELS[1] }).success).toBe(true);
    expect(sarvamSettingsPatchSchema.safeParse({ dailyLimitPerTenant: 1 }).success).toBe(true);
    expect(sarvamSettingsPatchSchema.safeParse({ dailyLimitPerTenant: 1000 }).success).toBe(true);
    expect(sarvamSettingsPatchSchema.safeParse({ enabled: true }).success).toBe(true);
    expect(sarvamSettingsPatchSchema.safeParse({}).success).toBe(false);
    expect(sarvamSettingsPatchSchema.safeParse({ model: 'other' }).success).toBe(false);
    for (const bad of [0, 1001, 1.5, '20']) {
      expect(sarvamSettingsPatchSchema.safeParse({ dailyLimitPerTenant: bad }).success, String(bad)).toBe(false);
    }
    expect(sarvamSettingsPatchSchema.safeParse({ enabled: 'yes' }).success).toBe(false);
    expect(sarvamSettingsPatchSchema.safeParse({ enabled: true, extra: 1 }).success).toBe(false);
  });
});

describe('integration connection-test contract', () => {
  it('accepts a success and every fixed failure reason', () => {
    expect(integrationTestResultSchema.safeParse({ ok: true }).success).toBe(true);
    for (const reason of TEST_FAILURE_REASONS) {
      expect(integrationTestResultSchema.safeParse({ ok: false, reason }).success, reason).toBe(true);
    }
  });

  it('rejects a missing reason, an unknown reason, a reason on success, a missing ok and an extra key', () => {
    expect(integrationTestResultSchema.safeParse({ ok: false }).success).toBe(false);
    expect(integrationTestResultSchema.safeParse({ ok: false, reason: 'SOMETHING' }).success).toBe(false);
    expect(integrationTestResultSchema.safeParse({ ok: true, reason: 'REJECTED_KEY' }).success).toBe(false);
    expect(integrationTestResultSchema.safeParse({ reason: 'REJECTED_KEY' }).success).toBe(false);
    expect(integrationTestResultSchema.safeParse({ ok: true, extra: 1 }).success).toBe(false);
    expect(integrationTestResultSchema.safeParse({ ok: false, reason: 'REJECTED_KEY', extra: 1 }).success).toBe(false);
  });
});

describe('admin games contract', () => {
  const game = {
    id: 'perfect-pour',
    name: 'Perfect Pour',
    description: 'Pour the chai.',
    isActive: true,
    defaultConfig: {},
    version: 1,
    createdAt: '2026-12-14T00:00:00.000Z',
  };

  it('accepts well-formed game ids and rejects malformed or out-of-range ones', () => {
    for (const id of ['perfect-pour', 'abc', 'a1-b2-c3']) {
      expect(gameIdSchema.safeParse(id).success, id).toBe(true);
    }
    expect(gameIdSchema.safeParse('a'.repeat(40)).success).toBe(true);
    for (const id of ['ab', 'a'.repeat(41), 'Perfect-Pour', 'perfect_pour', '-abc', 'abc-', 'a--b', 'a b', '']) {
      expect(gameIdSchema.safeParse(id).success, id).toBe(false);
    }
  });

  it('trims the create name, accepts missing description and config, and rejects bad creates', () => {
    const parsed = createGameRequestSchema.parse({ id: 'chai-catch', name: '  Chai Catch  ' });
    expect(parsed.name).toBe('Chai Catch');
    expect(parsed.description).toBeUndefined();
    expect(parsed.defaultConfig).toBeUndefined();
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch', name: 'Chai Catch', description: '  Catch the chai.  ', defaultConfig: { speed: 2 } }).success).toBe(true);
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch', name: '' }).success).toBe(false);
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch', name: '   ' }).success).toBe(false);
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch', name: 'x'.repeat(61) }).success).toBe(false);
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch', name: 'Chai Catch', description: 'x'.repeat(281) }).success).toBe(false);
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch', name: 'Chai Catch', isActive: true }).success).toBe(false);
    expect(createGameRequestSchema.safeParse({ name: 'Chai Catch' }).success).toBe(false);
    expect(createGameRequestSchema.safeParse({ id: 'chai-catch' }).success).toBe(false);
  });

  it('accepts any JSON object as a default config up to the size limit and rejects non-objects', () => {
    expect(defaultConfigSchema.safeParse({}).success).toBe(true);
    expect(defaultConfigSchema.safeParse({ speed: 2, nested: { a: [1, 2, { b: null }] } }).success).toBe(true);
    for (const bad of [[], 'x', 5, null]) {
      expect(defaultConfigSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    const atLimit = { data: 'x'.repeat(16384 - JSON.stringify({ data: '' }).length) };
    expect(JSON.stringify(atLimit).length).toBe(16384);
    expect(defaultConfigSchema.safeParse(atLimit).success).toBe(true);
    const overLimit = { data: 'x'.repeat(16385 - JSON.stringify({ data: '' }).length) };
    expect(JSON.stringify(overLimit).length).toBe(16385);
    expect(defaultConfigSchema.safeParse(overLimit).success).toBe(false);
  });

  it('accepts each patch field alone and rejects an empty patch, extra keys and bad values', () => {
    expect(gamePatchSchema.safeParse({ name: 'New Name' }).success).toBe(true);
    expect(gamePatchSchema.safeParse({ description: '' }).success).toBe(true);
    expect(gamePatchSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(gamePatchSchema.safeParse({ defaultConfig: { speed: 2 } }).success).toBe(true);
    expect(gamePatchSchema.safeParse({}).success).toBe(false);
    expect(gamePatchSchema.safeParse({ version: 5 }).success).toBe(false);
    expect(gamePatchSchema.safeParse({ id: 'chai-catch' }).success).toBe(false);
    expect(gamePatchSchema.safeParse({ createdAt: '2026-12-14T00:00:00.000Z' }).success).toBe(false);
    expect(gamePatchSchema.safeParse({ isActive: 'yes' }).success).toBe(false);
    expect(gamePatchSchema.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
  });

  it('accepts a game and an empty list, and rejects version 0 and a missing field', () => {
    expect(gameSchema.safeParse(game).success).toBe(true);
    expect(gameSchema.safeParse({ ...game, version: 0 }).success).toBe(false);
    expect(gameSchema.safeParse({ ...game, name: undefined }).success).toBe(false);
    expect(gamesListResponseSchema.safeParse({ games: [] }).success).toBe(true);
    expect(gamesListResponseSchema.safeParse({ games: [game] }).success).toBe(true);
    expect(gamesListResponseSchema.safeParse({}).success).toBe(false);
  });
});
