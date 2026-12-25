import { z } from 'zod';

/** Languages a cafe can pick. Hinglish is Hindi in Latin letters. */
export const LANGUAGES = ['en', 'hi', 'hinglish'] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

/** App routes and names a cafe must not take: `play.phirse.in/<slug>` shares its first path segment with them. */
export const RESERVED_SLUGS: readonly string[] = [
  'admin', 'api', 'app', 'assets', 'brand', 'cafe', 'cafes', 'fonts', 'health', 'help', 'icons', 'index', 'login',
  'logout', 'manifest', 'phirse', 'play', 'privacy', 'redeem', 'static', 'stop', 'support', 'sw', 'terms', 'v1',
];

/** The cafe's address on the player app. Chosen once: printed QR codes depend on it. */
export const slugSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be lowercase letters and digits separated by single hyphens')
  .refine((slug) => !RESERVED_SLUGS.includes(slug), { error: 'this address is reserved' });

/** Ten digits of an Indian mobile number, without +91. */
export const phoneSchema = z.string().regex(/^[6-9]\d{9}$/);

export const otpCodeSchema = z.string().regex(/^\d{4}$/);
export const staffPinSchema = z.string().regex(/^\d{4}$/);

/** A cafe's own colour. It is only ever used as a fill. */
export const accentSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const DEFAULT_ACCENT = '#155E4B';

/** Letters and digits that cannot be misread at a counter: no 0, 1, I, L, O or U. */
export const VOUCHER_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const VOUCHER_CODE_LENGTH = 6;
export const voucherCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${VOUCHER_CODE_ALPHABET}]{${String(VOUCHER_CODE_LENGTH)}}$`));

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const okResponseSchema = z.object({ ok: z.literal(true) });
export type OkResponse = z.infer<typeof okResponseSchema>;

/** One of the cities Super-Admin manages. */
export const cityOptionSchema = z.object({ id: z.uuid(), name: z.string() });
export type CityOption = z.infer<typeof cityOptionSchema>;
