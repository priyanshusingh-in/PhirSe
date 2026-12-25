import { z } from 'zod';
import { otpCodeSchema, phoneSchema } from './fields';

/** `GET /v1/privacy/contact`. The officer is null until Super-Admin has entered one. */
export const privacyContactSchema = z.object({
  supportEmail: z.string(),
  grievanceOfficer: z.object({ name: z.string(), email: z.string() }).nullable(),
});
export type PrivacyContact = z.infer<typeof privacyContactSchema>;

/** The signed token from an offer's stop link. */
export const optOutRequestSchema = z.strictObject({ token: z.string().min(1).max(300) });
export type OptOutRequest = z.infer<typeof optOutRequestSchema>;

export const eraseRequestSchema = z.strictObject({
  phone: phoneSchema,
  turnstileToken: z.string().min(1).max(4096),
});
export type EraseRequest = z.infer<typeof eraseRequestSchema>;

export const eraseConfirmRequestSchema = z.strictObject({ phone: phoneSchema, code: otpCodeSchema });
export type EraseConfirmRequest = z.infer<typeof eraseConfirmRequestSchema>;
