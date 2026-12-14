import { describe, expect, it } from 'vitest';
import { maskedHint } from './integrations.ts';

describe('maskedHint', () => {
  it('shows only the last four characters of a 16-character value', () => {
    expect(maskedHint('abcdefghijklmnop')).toBe('••••mnop');
  });

  it('shows eight bullets and no character of a 15-character value', () => {
    const hint = maskedHint('abcdefghijklmno');
    expect(hint).toBe('••••••••');
    for (const character of 'abcdefghijklmno') expect(hint).not.toContain(character);
  });

  it('shows only the last four characters of a 2048-character value', () => {
    const value = `${'q'.repeat(2044)}wxyz`;
    const hint = maskedHint(value);
    expect(hint).toBe('••••wxyz');
    expect(hint).not.toContain('q');
  });

  it('never contains characters other than the four last ones', () => {
    const value = '0123456789ABCDEF';
    const hint = maskedHint(value);
    expect(hint).toBe('••••CDEF');
    for (const character of '0123456789AB') expect(hint).not.toContain(character);
  });
});
