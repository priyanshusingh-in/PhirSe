import { z } from 'zod';

export const adminSummarySchema = z.object({
  id: z.uuid(),
  email: z.string(),
});
export type AdminSummary = z.infer<typeof adminSummarySchema>;

export const adminMeResponseSchema = z.object({
  admin: adminSummarySchema,
});
export type AdminMeResponse = z.infer<typeof adminMeResponseSchema>;

const emailSchema = z.string().trim().min(3).max(254);
const passwordSchema = z.string().min(1).max(200);

export const adminLoginRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  code: z.string().min(1).max(32).optional(),
});
export type AdminLoginRequest = z.infer<typeof adminLoginRequestSchema>;

export const adminEnrolStartRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});
export type AdminEnrolStartRequest = z.infer<typeof adminEnrolStartRequestSchema>;

export const adminEnrolStartResponseSchema = z.object({
  secret: z.string(),
  otpauthUri: z.string(),
});
export type AdminEnrolStartResponse = z.infer<typeof adminEnrolStartResponseSchema>;

export const adminEnrolConfirmRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  code: z.string().regex(/^\d{6}$/),
});
export type AdminEnrolConfirmRequest = z.infer<typeof adminEnrolConfirmRequestSchema>;

export const adminEnrolConfirmResponseSchema = z.object({
  admin: adminSummarySchema,
  recoveryCodes: z.array(z.string()).length(10),
});
export type AdminEnrolConfirmResponse = z.infer<typeof adminEnrolConfirmResponseSchema>;

export const adminLoginResponseSchema = z.object({
  admin: adminSummarySchema,
});
export type AdminLoginResponse = z.infer<typeof adminLoginResponseSchema>;
