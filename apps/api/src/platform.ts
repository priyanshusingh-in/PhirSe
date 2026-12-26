import type { PlatformStatus } from '@phirse/shared';
import type { Db } from './db/client';
import { platformConfig } from './db/schema';

/** The Launch Gate. A missing config row counts as not live, so the gate fails closed. */
export async function loadPlatformStatus(db: Db): Promise<PlatformStatus> {
  const [config] = await db.select().from(platformConfig).limit(1);
  if (config?.isPlatformLive) return { isLive: true };
  return {
    isLive: false,
    comingSoon: {
      player: {
        headline: config?.playerComingSoonHeadline ?? 'Launching shortly',
        subtext: config?.playerComingSoonSubtext ?? 'PhirSe will be back soon.',
      },
      partner: {
        headline: config?.partnerComingSoonHeadline ?? 'Launching shortly',
        subtext: config?.partnerComingSoonSubtext ?? 'The partner portal will open soon.',
      },
      supportEmail: config?.supportEmail ?? 'support@example.com',
    },
  };
}
