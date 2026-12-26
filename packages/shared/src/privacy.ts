import { z } from 'zod';

/** `GET /v1/privacy/contact`. The officer is null until Super-Admin has entered one. */
export const privacyContactSchema = z.object({
  supportEmail: z.string(),
  grievanceOfficer: z.object({ name: z.string(), email: z.string() }).nullable(),
});
export type PrivacyContact = z.infer<typeof privacyContactSchema>;

/** The signed token from an offer's stop link. */
export const optOutRequestSchema = z.strictObject({ token: z.string().min(1).max(300) });
export type OptOutRequest = z.infer<typeof optOutRequestSchema>;

/**
 * `GET /v1/auth/session`: who is signed in. A player whose deletion is pending can only read this, restore or sign out.
 * `deletionDate` is the day the account is erased (YYYY-MM-DD, India time).
 */
export const accountStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('SIGNED_OUT') }),
  z.object({ state: z.literal('ACTIVE') }),
  z.object({ state: z.literal('DELETION_PENDING'), deletionDate: z.string() }),
]);
export type AccountStatus = z.infer<typeof accountStatusSchema>;
