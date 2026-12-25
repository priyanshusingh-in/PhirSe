import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCENT,
  REDEEM_PATH,
  RESERVED_SLUGS,
  VOUCHER_CODE_ALPHABET,
  accentSchema,
  codeFromRedeemLink,
  contrastRatio,
  emailSchema,
  otpCodeSchema,
  phoneSchema,
  redeemLink,
  slugSchema,
  staffPinSchema,
  textOnAccent,
  voucherCodeSchema,
} from './index';

const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, values: unknown[]) => {
  for (const value of values) expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(true);
};
const refuses = (schema: { safeParse(value: unknown): { success: boolean } }, values: unknown[]) => {
  for (const value of values) expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(false);
};

describe('cafe address', () => {
  it('takes lowercase groups joined by single hyphens', () => {
    accepts(slugSchema, ['kulhad-house', 'abc', 'cafe-21', 'a'.repeat(40)]);
    refuses(slugSchema, ['ab', 'a'.repeat(41), 'Kulhad', 'kulhad_house', '-abc', 'abc-', 'a--b', 'a b', 'a/b', '']);
    expect(slugSchema.parse('  kulhad-house ')).toBe('kulhad-house');
  });

  it('refuses every name the apps use themselves', () => {
    expect(RESERVED_SLUGS).toContain('privacy');
    refuses(slugSchema, [...RESERVED_SLUGS]);
  });
});

describe('codes a person types', () => {
  it('takes a ten digit Indian mobile number', () => {
    accepts(phoneSchema, ['9876543210', '6000000000']);
    refuses(phoneSchema, ['5876543210', '987654321', '98765432100', '+919876543210', '98765 43210']);
  });

  it('takes exactly four digits for the login code and the staff PIN', () => {
    for (const schema of [otpCodeSchema, staffPinSchema]) {
      accepts(schema, ['0000', '4821']);
      refuses(schema, ['482', '48211', '48a1', 4821]);
    }
  });

  it('takes a voucher code of six characters that cannot be misread, in any case', () => {
    for (const misread of ['0', '1', 'I', 'L', 'O', 'U']) expect(VOUCHER_CODE_ALPHABET).not.toContain(misread);
    expect(voucherCodeSchema.parse(' ab2cd3 ')).toBe('AB2CD3');
    refuses(voucherCodeSchema, ['AB2CD', 'AB2CD34', 'AB0CD3', 'ABICD3', 'AB-CD3']);
  });

  it('lowercases an email and checks it', () => {
    expect(emailSchema.parse('  Owner@Example.COM ')).toBe('owner@example.com');
    refuses(emailSchema, ['owner', 'owner@', `${'a'.repeat(250)}@b.in`]);
  });
});

describe('colours', () => {
  it('measures WCAG contrast', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#155E4B', '#155E4B')).toBe(1);
    expect(contrastRatio('#FFFFFF', '#000000')).toBe(contrastRatio('#000000', '#FFFFFF'));
  });

  it('puts the more readable of white and black on a cafe colour', () => {
    expect(textOnAccent(DEFAULT_ACCENT)).toBe('#FFFFFF');
    expect(textOnAccent('#FFFF00')).toBe('#000000');
    // Every colour a cafe can pick gets text of at least 4.5 to 1.
    for (let value = 0; value <= 0xffffff; value += 4099) {
      const accent = `#${value.toString(16).padStart(6, '0')}`;
      expect(contrastRatio(accent, textOnAccent(accent)), accent).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('takes a six digit hex colour only', () => {
    accepts(accentSchema, ['#155E4B', '#abcdef']);
    refuses(accentSchema, ['155E4B', '#FFF', '#155E4B80', 'green', 'url(x)']);
  });
});

describe('redeem link', () => {
  const origin = 'https://app.phirse.in';

  it('is read back from what the voucher QR holds', () => {
    const link = redeemLink(origin, 'AB2CD3');
    expect(link).toBe(`${origin}${REDEEM_PATH}#code=AB2CD3`);
    expect(codeFromRedeemLink(link, origin)).toBe('AB2CD3');
    expect(codeFromRedeemLink(redeemLink(origin, 'ab2cd3'), origin)).toBe('AB2CD3');
  });

  it('is refused when it is anything else a camera might see', () => {
    for (const text of [
      'AB2CD3',
      'https://evil.example/redeem#code=AB2CD3',
      `${origin}.evil.example/redeem#code=AB2CD3`,
      `${origin}/redeem?code=AB2CD3`,
      `${redeemLink(origin, 'AB2CD3')}&next=https://evil.example`,
      redeemLink(origin, 'AB0CD3'),
      'upi://pay?pa=someone@bank',
      '',
    ]) {
      expect(codeFromRedeemLink(text, origin), text).toBeNull();
    }
  });
});
