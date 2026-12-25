import { desc } from 'drizzle-orm';
import type { Conn } from './db/client';
import { platformPricing } from './db/schema';
import { AppError } from './errors';

/** Newest pricing row first: `created_at` descending, then `id` descending. */
export const newestPricingFirst = () => [desc(platformPricing.createdAt), desc(platformPricing.id)] as const;

export async function currentPricing(db: Conn): Promise<typeof platformPricing.$inferSelect> {
  const [row] = await db.select().from(platformPricing).orderBy(...newestPricingFirst()).limit(1);
  if (!row) throw new AppError('PRICING_NOT_CONFIGURED', 'Pricing is not set up yet');
  return row;
}
