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
