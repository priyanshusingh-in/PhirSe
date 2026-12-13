import { describe, expect, it } from 'vitest';

import { formatPaise, paiseToInput, quotaFromText, rupeesToPaise } from './money';

describe('rupeesToPaise', () => {
  it('accepts plain, decimal, padded and trimmed values', () => {
    expect(rupeesToPaise('999')).toBe(99900);
    expect(rupeesToPaise('999.5')).toBe(99950);
    expect(rupeesToPaise('999.50')).toBe(99950);
    expect(rupeesToPaise('0.05')).toBe(5);
    expect(rupeesToPaise('0')).toBe(0);
    expect(rupeesToPaise(' 12 ')).toBe(1200);
  });

  it('returns null for anything that is not a plain rupee amount', () => {
    for (const text of ['', '.5', '1.', '1.005', '-5', '1e3', '1,000', '₹5', 'abc', '1 2', '１２']) {
      expect(rupeesToPaise(text)).toBeNull();
    }
  });

  it('gives exact paise for the float traps', () => {
    expect(rupeesToPaise('1.10')).toBe(110);
    expect(rupeesToPaise('0.07')).toBe(7);
    expect(rupeesToPaise('19.99')).toBe(1999);
    expect(rupeesToPaise('4.35')).toBe(435);
  });
});

describe('quotaFromText', () => {
  it('accepts whole numbers', () => {
    expect(quotaFromText('0')).toBe(0);
    expect(quotaFromText('500')).toBe(500);
    expect(quotaFromText(' 42 ')).toBe(42);
  });

  it('returns null for anything that is not a whole number', () => {
    for (const text of ['', '1.5', '-3', 'abc', '1 2', '１２']) {
      expect(quotaFromText(text)).toBeNull();
    }
  });

  it('rejects a value beyond the safe integer range', () => {
    expect(quotaFromText('99999999999999999999')).toBeNull();
  });

  it('does not reject a value above the API limit; the schema does that', () => {
    expect(quotaFromText('2000000001')).toBe(2000000001);
  });
});

describe('formatPaise', () => {
  it('groups Indian digits and keeps two decimals', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(5)).toBe('₹0.05');
    expect(formatPaise(150)).toBe('₹1.50');
    expect(formatPaise(99900)).toBe('₹999.00');
    expect(formatPaise(199900)).toBe('₹1,999.00');
    expect(formatPaise(123456789)).toBe('₹12,34,567.89');
  });
});

describe('paiseToInput', () => {
  it('round-trips through rupeesToPaise', () => {
    for (const paise of [0, 5, 150, 99900, 199900, 123456789]) {
      expect(rupeesToPaise(paiseToInput(paise))).toBe(paise);
    }
  });

  it('trims trailing zeros', () => {
    expect(paiseToInput(99900)).toBe('999');
    expect(paiseToInput(150)).toBe('1.5');
    expect(paiseToInput(5)).toBe('0.05');
  });
});
