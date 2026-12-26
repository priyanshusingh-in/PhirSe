import { describe, expect, it } from 'vitest';
import { accountStatusSchema } from './index';

describe('account status', () => {
  it('accepts signed out, active, and deletion pending with its date', () => {
    expect(accountStatusSchema.safeParse({ state: 'SIGNED_OUT' }).success).toBe(true);
    expect(accountStatusSchema.safeParse({ state: 'ACTIVE' }).success).toBe(true);
    expect(accountStatusSchema.safeParse({ state: 'DELETION_PENDING', deletionDate: '2027-01-24' }).success).toBe(true);
  });

  it('refuses a deletion pending status with no deletion date', () => {
    expect(accountStatusSchema.safeParse({ state: 'DELETION_PENDING' }).success).toBe(false);
  });

  it('refuses an unknown state', () => {
    expect(accountStatusSchema.safeParse({ state: 'DELETED' }).success).toBe(false);
  });
});
