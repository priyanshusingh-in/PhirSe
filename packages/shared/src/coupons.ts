import { z } from 'zod';

/** Typed in any case, stored upper case: `chai10` and `CHAI10` are one coupon. */
export const couponCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/)
  .transform((code) => code.toUpperCase());

/** `POST /v1/admin/coupons` request. */
export const couponCreateSchema = z
  .strictObject({
    code: couponCodeSchema,
    percentOff: z.int().min(1).max(100),
    startsOn: z.iso.date().nullable(),
    expiresOn: z.iso.date(),
    maxUses: z.int().min(1).max(1_000_000),
  })
  .refine((coupon) => coupon.startsOn === null || coupon.startsOn <= coupon.expiresOn, {
    error: 'The start date must be on or before the expiry date',
    path: ['startsOn'],
  });
export type CouponCreate = z.infer<typeof couponCreateSchema>;

/**
 * One coupon as Super-Admin sees it. `usedCount` counts the cafes that have used it; `reservedCount` counts the unpaid
 * orders that hold a use until they are paid.
 */
export const couponSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  percentOff: z.int(),
  startsOn: z.string().nullable(),
  expiresOn: z.string(),
  maxUses: z.int(),
  usedCount: z.int().min(0),
  reservedCount: z.int().min(0),
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type Coupon = z.infer<typeof couponSchema>;

/** `GET /v1/admin/coupons`, newest first. */
export const couponListResponseSchema = z.object({ coupons: z.array(couponSchema) });
export type CouponListResponse = z.infer<typeof couponListResponseSchema>;

/** `PATCH /v1/admin/coupons/:id`. A coupon can be switched off, never back on. */
export const couponPatchSchema = z.strictObject({ isActive: z.literal(false) });
export type CouponPatch = z.infer<typeof couponPatchSchema>;
