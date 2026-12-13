import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, matchTotpStep, newTotpSecret, otpauthUri, totpCode } from './totp';

const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const rfcKey = new TextEncoder().encode('12345678901234567890');

describe('RFC 4648 base32', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes and decodes %j', (plain, encoded) => {
    const bytes = new TextEncoder().encode(plain);
    expect(base32Encode(bytes)).toBe(encoded);
    expect(new TextDecoder().decode(base32Decode(encoded))).toBe(plain);
  });

  it('rejects characters outside the alphabet and accepts lowercase', () => {
    for (const bad of ['1', '8', '0']) expect(() => base32Decode(bad)).toThrow(/outside the alphabet/);
    expect(new TextDecoder().decode(base32Decode('mzxw6'))).toBe('foo');
  });
});

describe('TOTP RFC 6238', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('matches Appendix B at %i seconds', async (seconds, expected) => {
    expect(base32Decode(rfcSecret)).toEqual(rfcKey);
    expect(await totpCode(rfcSecret, seconds * 1000)).toBe(expected);
  });

  it('matches current and adjacent steps, rejects distant and malformed codes', async () => {
    const now = 1_700_000_000_000;
    const currentStep = Math.floor(now / 30_000);
    expect(await matchTotpStep(rfcSecret, await totpCode(rfcSecret, now), now)).toBe(currentStep);
    expect(await matchTotpStep(rfcSecret, await totpCode(rfcSecret, now - 30_000), now)).toBe(currentStep - 1);
    expect(await matchTotpStep(rfcSecret, await totpCode(rfcSecret, now + 30_000), now)).toBe(currentStep + 1);
    expect(await matchTotpStep(rfcSecret, await totpCode(rfcSecret, now + 60_000), now)).toBeNull();
    expect(await matchTotpStep(rfcSecret, '12345', now)).toBeNull();
    expect(await matchTotpStep(rfcSecret, '12a456', now)).toBeNull();
    expect(await matchTotpStep(rfcSecret, '12 456', now)).toBeNull();
    expect(await matchTotpStep(rfcSecret, '005924', 1_234_567_890_000)).toBe(Math.floor(1_234_567_890_000 / 30_000));
  });

  it('creates a 20-byte secret and the exact otpauth URI', () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(otpauthUri('admin@example.com', rfcSecret)).toBe(
      'otpauth://totp/PhirSe:admin%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=PhirSe&algorithm=SHA1&digits=6&period=30',
    );
  });
});
