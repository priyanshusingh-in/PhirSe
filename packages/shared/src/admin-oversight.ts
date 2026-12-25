import { z } from 'zod';
import { campaignSchema } from './campaigns';
import { emailSchema } from './fields';
import { planStateSchema, tenantStatusSchema } from './states';

export const ADMIN_PAGE_SIZE = 25;

export const adminPageQuerySchema = z.object({
  search: z.string().trim().max(60).default(''),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

// ---- Cafes and cities

/** One cafe as Super-Admin sees it: business details only, no customer data. */
export const adminTenantSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  ownerEmail: z.string(),
  emailVerified: z.boolean(),
  status: tenantStatusSchema,
  planState: planStateSchema,
  paidUntil: z.string().nullable(),
  city: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminTenant = z.infer<typeof adminTenantSchema>;

export const adminTenantsResponseSchema = z.object({ tenants: z.array(adminTenantSchema), hasMore: z.boolean() });
export type AdminTenantsResponse = z.infer<typeof adminTenantsResponseSchema>;

export const adminTenantPatchSchema = z.strictObject({ status: tenantStatusSchema });
export type AdminTenantPatch = z.infer<typeof adminTenantPatchSchema>;

/** A plan end date that a missed payment webhook would have set, as YYYY-MM-DD. */
export const adminPaidUntilSchema = z.strictObject({ paidUntil: z.iso.date() });
export type AdminPaidUntil = z.infer<typeof adminPaidUntilSchema>;

export const adminOwnerEmailSchema = z.strictObject({ ownerEmail: emailSchema });
export type AdminOwnerEmail = z.infer<typeof adminOwnerEmailSchema>;

/** One payment order of a cafe, read-only. */
export const adminPaymentOrderSchema = z.object({
  id: z.uuid(),
  amountPaise: z.int(),
  discountPaise: z.int(),
  status: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminPaymentOrder = z.infer<typeof adminPaymentOrderSchema>;

export const adminPaymentOrdersResponseSchema = z.object({ orders: z.array(adminPaymentOrderSchema) });
export type AdminPaymentOrdersResponse = z.infer<typeof adminPaymentOrdersResponseSchema>;

export const adminCitySchema = z.object({ id: z.uuid(), name: z.string(), isActive: z.boolean(), cafes: z.int() });
export type AdminCity = z.infer<typeof adminCitySchema>;

export const adminCitiesResponseSchema = z.object({ cities: z.array(adminCitySchema) });
export type AdminCitiesResponse = z.infer<typeof adminCitiesResponseSchema>;

const cityNameSchema = z.string().trim().min(2).max(60);
export const createCityRequestSchema = z.strictObject({ name: cityNameSchema });
export type CreateCityRequest = z.infer<typeof createCityRequestSchema>;

export const cityPatchSchema = z
  .strictObject({ name: cityNameSchema.optional(), isActive: z.boolean().optional() })
  .refine((patch) => Object.keys(patch).length > 0);
export type CityPatch = z.infer<typeof cityPatchSchema>;

// ---- Campaign moderation

export const adminCampaignSchema = campaignSchema.extend({
  cafeName: z.string(),
  cafeSlug: z.string(),
  /** The full message as a customer would read it. */
  preview: z.string(),
});
export type AdminCampaign = z.infer<typeof adminCampaignSchema>;

/** `GET /v1/admin/campaigns`: everything waiting (oldest first), then the latest 25 decided network blasts. */
export const adminCampaignsResponseSchema = z.object({
  pending: z.array(adminCampaignSchema),
  recent: z.array(adminCampaignSchema),
});
export type AdminCampaignsResponse = z.infer<typeof adminCampaignsResponseSchema>;

/** `POST /v1/admin/campaigns/:id/review`. A rejected campaign is never sent. */
export const campaignReviewRequestSchema = z.strictObject({ decision: z.enum(['APPROVE', 'REJECT']) });
export type CampaignReviewRequest = z.infer<typeof campaignReviewRequestSchema>;

// ---- Compliance

const countSchema = z.int().min(0);

/** `GET /v1/admin/compliance/summary` */
export const complianceSummarySchema = z.object({
  players: countSchema,
  optedOut: countSchema,
  erased: countSchema,
});
export type ComplianceSummary = z.infer<typeof complianceSummarySchema>;

export const complianceLogsQuerySchema = z.object({
  kind: z.enum(['consent', 'admin']),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** `player` is a short tag made from the player's id: enough to follow one person's rows, not to find them. */
export const consentLogSchema = z.object({
  id: z.uuid(),
  player: z.string(),
  action: z.enum(['OPT_IN', 'OPT_OUT', 'ERASURE']),
  scope: z.string(),
  textVersion: z.string(),
  createdAt: z.string(),
});
export type ConsentLog = z.infer<typeof consentLogSchema>;

export const adminLogSchema = z.object({
  id: z.uuid(),
  adminEmail: z.string(),
  action: z.string(),
  targetId: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminLog = z.infer<typeof adminLogSchema>;

/** `GET /v1/admin/compliance/logs?kind=…&page=…`, newest first. */
export const complianceLogsResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('consent'), logs: z.array(consentLogSchema), hasMore: z.boolean() }),
  z.object({ kind: z.literal('admin'), logs: z.array(adminLogSchema), hasMore: z.boolean() }),
]);
export type ComplianceLogsResponse = z.infer<typeof complianceLogsResponseSchema>;
