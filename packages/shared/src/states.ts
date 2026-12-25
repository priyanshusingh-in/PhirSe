import { z } from 'zod';

// Statuses the database stores (spec 9.1). Every status changes through a `WHERE status = <expected>` guard,
// so the lists below are the only states a row can be in and no two of them can hold at once.

/** ACTIVE to REDEEMED or EXPIRED; ACTIVE and PIN_LOCKED swap; a locked voucher can still be redeemed by the owner. */
export const VOUCHER_STATUSES = ['ACTIVE', 'REDEEMED', 'EXPIRED', 'PIN_LOCKED'] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

/** ACTIVE to COMPLETED or REJECTED_CHEAT, once. */
export const GAME_SESSION_STATUSES = ['ACTIVE', 'COMPLETED', 'REJECTED_CHEAT'] as const;
export type GameSessionStatus = (typeof GAME_SESSION_STATUSES)[number];

/** PENDING_APPROVAL to QUEUED or REJECTED; QUEUED to SENDING; SENDING to COMPLETED. */
export const CAMPAIGN_STATUSES = ['PENDING_APPROVAL', 'QUEUED', 'SENDING', 'COMPLETED', 'REJECTED'] as const;
export const campaignStatusSchema = z.enum(CAMPAIGN_STATUSES);
export type CampaignStatus = z.infer<typeof campaignStatusSchema>;

export const PLAN_TIERS = ['BASE', 'PRO'] as const;
export const planTierSchema = z.enum(PLAN_TIERS);
export type PlanTier = z.infer<typeof planTierSchema>;

/** Where a cafe stands with its monthly plan. UNPAID (never paid) and LAPSED both stop play, OTPs and blasts. */
export const PLAN_STATES = ['UNPAID', 'PAID', 'GRACE', 'LAPSED'] as const;
export const planStateSchema = z.enum(PLAN_STATES);
export type PlanState = z.infer<typeof planStateSchema>;

export const TENANT_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export const tenantStatusSchema = z.enum(TENANT_STATUSES);
export type TenantStatus = z.infer<typeof tenantStatusSchema>;

/**
 * What the player app is showing. One state at a time, so two screens can never show together.
 * The screens for signing in and playing add their states here when they are built.
 */
export type PlayerState =
  | { kind: 'loading' }
  | { kind: 'coming-soon'; headline: string; subtext: string; supportEmail: string }
  | { kind: 'live' }
  | { kind: 'unavailable' };
