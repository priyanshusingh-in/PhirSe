import { describe, expect, it } from 'vitest';
import { hashRecoveryCode, newRecoveryCodes, normaliseRecoveryCode } from './recovery-codes';

describe('recovery codes', () => {
  it('creates ten distinct codes in the documented format', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes.every((code) => /^[A-Z2-7]{5}-[A-Z2-7]{5}$/.test(code))).toBe(true);
  });

  it('maps every base32 symbol over 200 generated codes', () => {
    const alphabet = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567');
    for (const code of Array.from({ length: 20 }, () => newRecoveryCodes()).flat()) {
      for (const char of code.replace('-', '')) alphabet.delete(char);
    }
    expect([...alphabet]).toEqual([]);
  });

  it('normalises dashed, spaced and lowercase spellings consistently', () => {
    const spellings = ['abcde-fghij', 'ABCDE FGHIJ', 'abcdefghij'];
    expect(spellings.map(normaliseRecoveryCode)).toEqual(['ABCDEFGHIJ', 'ABCDEFGHIJ', 'ABCDEFGHIJ']);
  });

  it('hashes all equivalent spellings to the same 64-character hex value', async () => {
    const hashes = await Promise.all(['abcde-fghij', 'ABCDE FGHIJ', 'abcdefghij'].map(hashRecoveryCode));
    expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(hashes).size).toBe(1);
  });
});
