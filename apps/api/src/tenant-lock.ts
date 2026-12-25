import { eq } from 'drizzle-orm';
import type { Conn } from './db/client';
import { tenants } from './db/schema';

/** Lock the cafe's row until the transaction ends. Take this before writing any row that points at the cafe. */
export async function lockTenant(tx: Conn, tenantId: string): Promise<typeof tenants.$inferSelect> {
  const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId)).for('update');
  if (!tenant) throw new Error('tenant not found');
  return tenant;
}
