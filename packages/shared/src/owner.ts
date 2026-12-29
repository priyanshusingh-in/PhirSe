import { z } from 'zod';
import { gameIdSchema } from './admin-games';
import {
  accentSchema,
  cityOptionSchema,
  emailSchema,
  languageSchema,
  slugSchema,
  staffPinSchema,
  voucherCodeSchema,
} from './fields';
import { DEFAULT_FLAVOUR, flavourSchema } from './flavour';
import { planStateSchema, tenantStatusSchema } from './states';

// ---- Sign-up and sign-in

const newPasswordSchema = z.string().min(10).max(200);
const cafeNameSchema = z.string().trim().min(2).max(60);
/** Links in our emails carry 32 random bytes as base64url. */
const linkTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const ownerRegisterRequestSchema = z.strictObject({
  cafeName: cafeNameSchema,
  slug: slugSchema,
  email: emailSchema,
  password: newPasswordSchema,
});
export type OwnerRegisterRequest = z.infer<typeof ownerRegisterRequestSchema>;

export const ownerLoginRequestSchema = z.strictObject({ email: emailSchema, password: z.string().min(1).max(200) });
export type OwnerLoginRequest = z.infer<typeof ownerLoginRequestSchema>;

/** Where a cafe writes when its account is suspended, and the answer its routes give. */
export const SUPPORT_EMAIL = 'hello@bytefwd.tech';
export const SUSPENDED_TEXT = `This cafe is suspended. Write to ${SUPPORT_EMAIL}`;

export const verifyEmailRequestSchema = z.strictObject({ token: linkTokenSchema });
export type VerifyEmailRequest = z.infer<typeof verifyEmailRequestSchema>;

export const forgotPasswordRequestSchema = z.strictObject({ email: emailSchema });
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;

export const resetPasswordRequestSchema = z.strictObject({ token: linkTokenSchema, password: newPasswordSchema });
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

// ---- The cafe

/** `GET /v1/owner/tenant`: the owner's own cafe. Also the answer of register, login and every change to the cafe. */
export const ownerCafeSchema = z.object({
  slug: z.string(),
  name: z.string(),
  ownerEmail: z.string(),
  emailVerified: z.boolean(),
  status: tenantStatusSchema,
  plan: z.object({ state: planStateSchema, paidUntil: z.string().nullable() }),
  accent: z.string(),
  language: languageSchema,
  flavour: flavourSchema.default(DEFAULT_FLAVOUR),
  hasStaffPin: z.boolean(),
  cityId: z.uuid().nullable(),
  area: z.string().nullable(),
  address: z.string().nullable(),
  imagePath: z.string().nullable(),
  isListed: z.boolean(),
});
export type OwnerCafe = z.infer<typeof ownerCafeSchema>;

/** `PATCH /v1/owner/tenant`: at least one field. The slug never changes, because printed QR codes hold it. */
export const ownerCafePatchSchema = z
  .strictObject({
    name: cafeNameSchema.optional(),
    accent: accentSchema.optional(),
    language: languageSchema.optional(),
    flavour: flavourSchema.optional(),
    staffPin: staffPinSchema.optional(),
    cityId: z.uuid().nullable().optional(),
    area: z.string().trim().max(60).optional(),
    address: z.string().trim().max(200).optional(),
    isListed: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);
export type OwnerCafePatch = z.infer<typeof ownerCafePatchSchema>;

/** `PUT /v1/owner/tenant/image` takes the raw file. The dashboard shrinks it first. */
export const CAFE_IMAGE_MAX_BYTES = 300 * 1024;

export const citiesResponseSchema = z.object({ cities: z.array(cityOptionSchema) });
export type CitiesResponse = z.infer<typeof citiesResponseSchema>;

// ---- Games

export const ownerGameSchema = z.object({
  id: gameIdSchema,
  name: z.string(),
  description: z.string(),
  isEnabled: z.boolean(),
  /** Empty until the owner has set up the game. */
  rewardTitle: z.string(),
  consolationText: z.string().nullable(),
  dailyRedemptionLimit: z.int(),
  maxWinsPerPlayerPerDay: z.int(),
  maxPlaysPerPlayerPerDay: z.int(),
  /** 1 means the voucher ends the day it is won, India time. */
  voucherValidDays: z.int(),
  config: z.record(z.string(), z.unknown()),
});
export type OwnerGame = z.infer<typeof ownerGameSchema>;

/** `GET /v1/owner/games` */
export const ownerGamesResponseSchema = z.object({ games: z.array(ownerGameSchema) });
export type OwnerGamesResponse = z.infer<typeof ownerGamesResponseSchema>;

export const DEFAULT_DAILY_REWARD_LIMIT = 50;
export const DEFAULT_WINS_PER_PLAYER = 1;
export const DEFAULT_PLAYS_PER_PLAYER = 1;
export const MAX_PLAYS_PER_PLAYER = 20;
export const DEFAULT_VOUCHER_VALID_DAYS = 1;
export const MAX_VOUCHER_VALID_DAYS = 30;

/** `PATCH /v1/owner/games/:gameId`. `config` is checked against the game's own rules. */
export const ownerGamePatchSchema = z
  .strictObject({
    isEnabled: z.boolean().optional(),
    rewardTitle: z.string().trim().min(3).max(60).optional(),
    consolationText: z.string().trim().max(120).nullable().optional(),
    dailyRedemptionLimit: z.int().min(1).max(10_000).optional(),
    maxWinsPerPlayerPerDay: z.int().min(1).max(10).optional(),
    maxPlaysPerPlayerPerDay: z.int().min(1).max(MAX_PLAYS_PER_PLAYER).optional(),
    voucherValidDays: z.int().min(1).max(MAX_VOUCHER_VALID_DAYS).optional(),
    config: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);
export type OwnerGamePatch = z.infer<typeof ownerGamePatchSchema>;

// ---- Counter

/** The fixed start of every voucher QR. The scanner accepts nothing else and never opens a scanned link. */
export const REDEEM_PATH = '/redeem';
export const redeemLink = (dashboardOrigin: string, code: string): string => `${dashboardOrigin}${REDEEM_PATH}#code=${code}`;

/** The code inside a scanned or opened redeem link, or null when the text is anything else. */
export function codeFromRedeemLink(text: string, dashboardOrigin: string): string | null {
  const prefix = redeemLink(dashboardOrigin, '');
  if (!text.startsWith(prefix)) return null;
  const parsed = voucherCodeSchema.safeParse(text.slice(prefix.length));
  return parsed.success ? parsed.data : null;
}

export const redeemCodeRequestSchema = z.strictObject({ code: voucherCodeSchema });
export type RedeemCodeRequest = z.infer<typeof redeemCodeRequestSchema>;

/** Today's rewards at this cafe, India time. `dailyLimit` is the sum over the enabled games. */
export const counterTodaySchema = z.object({ won: z.int(), redeemed: z.int(), dailyLimit: z.int() });
export type CounterToday = z.infer<typeof counterTodaySchema>;

export const redeemCodeResponseSchema = z.object({
  rewardTitle: z.string(),
  redeemedAt: z.string(),
  today: counterTodaySchema,
});
export type RedeemCodeResponse = z.infer<typeof redeemCodeResponseSchema>;

// ---- Analytics: counts only, never a person

export const ANALYTICS_DAYS = [1, 7, 30] as const;
export const analyticsQuerySchema = z.object({
  days: z.coerce.number().pipe(z.union([z.literal(1), z.literal(7), z.literal(30)])).default(7),
});
export type AnalyticsDays = (typeof ANALYTICS_DAYS)[number];

const countSchema = z.int().min(0);

export const analyticsSchema = z.object({
  days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
  funnel: z.object({
    scans: countSchema,
    played: countSchema,
    wins: countSchema,
    redeemed: countSchema,
  }),
  /** People who agreed to this cafe's offers and have not opted out. `eligibleNow` are outside both pauses. */
  audience: z.object({ all: countSchema, winners: countSchema, nonWinners: countSchema, eligibleNow: countSchema }),
});
export type Analytics = z.infer<typeof analyticsSchema>;
