import { describe, expect, it } from 'vitest';
import type { Tenant } from '../cafe';
import type { vouchers } from '../db/schema';
import { toVoucher } from './vouchers';

const row = {
  id: '00000000-0000-4000-8000-000000000001',
  code: 'ABCD1234',
  rewardTitle: 'Free chai',
  status: 'ACTIVE',
  expiresAt: new Date('2026-06-30T18:29:59Z'),
} as unknown as typeof vouchers.$inferSelect;

const cafe = (staffPinHash: string | null, language: string) =>
  ({ name: 'Chai Corner', staffPinHash, brandingJson: { language } }) as unknown as Tenant;

describe('voucher payload for the player', () => {
  it('says whether the cafe has a staff PIN, and carries the cafe language', () => {
    expect(toVoucher(row, cafe('hash', 'hi'))).toMatchObject({ status: 'ACTIVE', staffPinSet: true, cafeLanguage: 'hi' });
    expect(toVoucher(row, cafe(null, 'en'))).toMatchObject({ staffPinSet: false, cafeLanguage: 'en' });
  });
});
