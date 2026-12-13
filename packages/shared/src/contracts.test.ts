import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_STATUS, errorBodySchema, platformStatusSchema, adminMeResponseSchema } from './index';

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
