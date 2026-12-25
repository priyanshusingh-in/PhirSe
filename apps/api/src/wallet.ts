import type { LedgerEntryType } from '@phirse/shared';
import { eq } from 'drizzle-orm';
import type { Conn } from './db/client';
import { tenants, walletLedger } from './db/schema';

interface Entry {
  tenantId: string;
  type: LedgerEntryType;
  /** Positive for money in, negative for money out. */
  amountPaise: number;
  referenceId: string | null;
  /** The same key is applied only once. */
  idempotencyKey: string;
}

/** Lock the cafe's row until the transaction ends. Take this before writing any row that points at the cafe. */
export async function lockTenant(tx: Conn, tenantId: string): Promise<typeof tenants.$inferSelect> {
  const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId)).for('update');
  if (!tenant) throw new Error('tenant not found');
  return tenant;
}

/**
 * The only way the wallet changes. Must run inside a transaction. Returns false, and changes nothing, when the
 * money is not there. A key that was already applied returns true without applying it again.
 */
export async function applyEntry(tx: Conn, entry: Entry): Promise<boolean> {
  const tenant = await lockTenant(tx, entry.tenantId);
  const [done] = await tx
    .select({ id: walletLedger.id })
    .from(walletLedger)
    .where(eq(walletLedger.idempotencyKey, entry.idempotencyKey));
  if (done) return true;
  const balance = tenant.walletBalancePaise + entry.amountPaise;
  if (balance < 0) return false;
  await tx.update(tenants).set({ walletBalancePaise: balance }).where(eq(tenants.id, tenant.id));
  await tx.insert(walletLedger).values({
    tenantId: tenant.id,
    entryType: entry.type,
    amountPaise: entry.amountPaise,
    balanceAfterPaise: balance,
    referenceId: entry.referenceId,
    idempotencyKey: entry.idempotencyKey,
  });
  return true;
}
