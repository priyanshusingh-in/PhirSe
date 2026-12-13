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
