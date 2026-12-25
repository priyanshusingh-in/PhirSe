import { z } from 'zod';

/** `GET /v1/admin/platform/config` response: the singleton `platform_config` row (Sarvam columns excluded; API-10 owns those). */
export const adminPlatformConfigSchema = z.object({
  isPlatformLive: z.boolean(),
  playerComingSoonHeadline: z.string(),
  playerComingSoonSubtext: z.string(),
  partnerComingSoonHeadline: z.string(),
  partnerComingSoonSubtext: z.string(),
  supportEmail: z.string(),
  /** Shown on the privacy page (DPDP). Both empty until someone is appointed. */
  grievanceName: z.string(),
  grievanceEmail: z.string(),
  updatedAt: z.string(),
  updatedByAdminId: z.string().nullable(),
});
export type AdminPlatformConfig = z.infer<typeof adminPlatformConfigSchema>;

const headlineSchema = z.string().trim().min(1).max(80);
const subtextSchema = z.string().trim().min(1).max(240);
const supportEmailSchema = z.string().trim().max(254).pipe(z.email());

/** `PATCH /v1/admin/platform/config` request: every field optional, but at least one is required. */
export const adminPlatformConfigPatchSchema = z
  .strictObject({
    isPlatformLive: z.boolean().optional(),
    playerComingSoonHeadline: headlineSchema.optional(),
    playerComingSoonSubtext: subtextSchema.optional(),
    partnerComingSoonHeadline: headlineSchema.optional(),
    partnerComingSoonSubtext: subtextSchema.optional(),
    supportEmail: supportEmailSchema.optional(),
    grievanceName: z.string().trim().max(80).optional(),
    grievanceEmail: z.union([z.literal(''), supportEmailSchema]).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);
export type AdminPlatformConfigPatch = z.infer<typeof adminPlatformConfigPatchSchema>;

/** Whole paise / whole units only; the top of a Postgres integer so a typo is a clean 400, not a database error. */
const positiveIntSchema = z.int().min(1).max(2_000_000_000);

/** `POST /v1/admin/pricing` request. Pricing is versioned: this only ever inserts a new row. */
export const pricingInputSchema = z.strictObject({
  basePlanPaise: positiveIntSchema,
  proPlanPaise: positiveIntSchema,
  baseOtpQuota: positiveIntSchema,
  proOtpQuota: positiveIntSchema,
  otpOveragePaise: positiveIntSchema,
  whatsappMarketingPaise: positiveIntSchema,
});
export type PricingInput = z.infer<typeof pricingInputSchema>;

/** One `platform_pricing` row as the API returns it. */
export const pricingVersionSchema = z.object({
  id: z.uuid(),
  basePlanPaise: z.int(),
  proPlanPaise: z.int(),
  baseOtpQuota: z.int(),
  proOtpQuota: z.int(),
  otpOveragePaise: z.int(),
  whatsappMarketingPaise: z.int(),
  configuredByAdminId: z.uuid(),
  activeFrom: z.string(),
});
export type PricingVersion = z.infer<typeof pricingVersionSchema>;

export const pricingListResponseSchema = z.object({
  versions: z.array(pricingVersionSchema),
});
export type PricingListResponse = z.infer<typeof pricingListResponseSchema>;

const kpiCountSchema = z.int().min(0);

/** `GET /v1/admin/overview` response: readiness checklist and small KPI counts. Secret names only, never values. */
export const adminOverviewSchema = z.object({
  isPlatformLive: z.boolean(),
  readiness: z.object({
    pricingConfigured: z.boolean(),
    secretsConfigured: z.array(z.string()),
  }),
  kpis: z.object({
    activeTenants: kpiCountSchema,
    suspendedTenants: kpiCountSchema,
    players: kpiCountSchema,
    gameSessionsCompleted: kpiCountSchema,
    vouchersIssued: kpiCountSchema,
    vouchersRedeemed: kpiCountSchema,
    otpVerifiedLast30Days: kpiCountSchema,
  }),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;
