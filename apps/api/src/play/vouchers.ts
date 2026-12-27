import type { Voucher } from '@phirse/shared';
import { and, eq, lte } from 'drizzle-orm';
import { branding, type Tenant } from '../cafe';
import type { Db } from '../db/client';
import { tenants, vouchers } from '../db/schema';

type Row = typeof vouchers.$inferSelect;

/** Apply what time has done since the row was written: an old voucher expires, a PIN lock runs out. */
export async function settle(db: Db, row: Row, now: Date): Promise<Row> {
  if ((row.status === 'ACTIVE' || row.status === 'PIN_LOCKED') && row.expiresAt <= now) {
    await db.update(vouchers).set({ status: 'EXPIRED' }).where(and(eq(vouchers.id, row.id), eq(vouchers.status, row.status)));
    return { ...row, status: 'EXPIRED' };
  }
  if (row.status === 'PIN_LOCKED' && row.pinLockedUntil !== null && row.pinLockedUntil <= now) {
    await db
      .update(vouchers)
      .set({ status: 'ACTIVE', pinLockedUntil: null })
      .where(and(eq(vouchers.id, row.id), eq(vouchers.status, 'PIN_LOCKED'), lte(vouchers.pinLockedUntil, now)));
    return { ...row, status: 'ACTIVE', pinLockedUntil: null };
  }
  return row;
}

export function toVoucher(row: Row, cafe: Tenant): Voucher {
  const base = {
    id: row.id,
    code: row.code,
    rewardTitle: row.rewardTitle,
    cafeName: cafe.name,
    expiresAt: row.expiresAt.toISOString(),
    staffPinSet: cafe.staffPinHash !== null,
    cafeLanguage: branding(cafe).language,
    cafeFlavour: branding(cafe).flavour,
  };
  switch (row.status) {
    case 'REDEEMED':
      return { ...base, status: 'REDEEMED', redeemedAt: (row.redeemedAt ?? row.expiresAt).toISOString() };
    case 'PIN_LOCKED':
      return { ...base, status: 'PIN_LOCKED', pinLockedUntil: (row.pinLockedUntil ?? row.expiresAt).toISOString() };
    case 'EXPIRED':
      return { ...base, status: 'EXPIRED' };
    default:
      return { ...base, status: 'ACTIVE' };
  }
}

/** A player's own voucher with its cafe, settled to now. */
export async function ownVoucher(db: Db, voucherId: string, playerId: string) {
  const [found] = await db
    .select({ voucher: vouchers, cafe: tenants })
    .from(vouchers)
    .innerJoin(tenants, eq(tenants.id, vouchers.tenantId))
    .where(and(eq(vouchers.id, voucherId), eq(vouchers.playerId, playerId)))
    .limit(1);
  if (!found) return null;
  return { row: await settle(db, found.voucher, new Date()), cafe: found.cafe };
}
