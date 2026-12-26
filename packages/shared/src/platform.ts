import { z } from 'zod';

const comingSoonTextSchema = z.object({
  headline: z.string(),
  subtext: z.string(),
});

/** Body of `GET /v1/platform/status`, which is open even when the platform is not live. */
export const platformStatusSchema = z.discriminatedUnion('isLive', [
  z.object({ isLive: z.literal(true) }),
  z.object({
    isLive: z.literal(false),
    comingSoon: z.object({
      player: comingSoonTextSchema,
      partner: comingSoonTextSchema,
      supportEmail: z.email(),
    }),
  }),
]);
export type PlatformStatus = z.infer<typeof platformStatusSchema>;

/** Body of `GET /v1/platform/price`, open like the status. Null until Super-Admin sets a price. */
export const publicPriceSchema = z.object({ monthlyPaise: z.number().int().nonnegative().nullable() });
export type PublicPrice = z.infer<typeof publicPriceSchema>;
