import { z } from 'zod';
import { gameIdSchema } from './admin-games';
import { cityOptionSchema, languageSchema, slugSchema, staffPinSchema } from './fields';
import { DEFAULT_FLAVOUR, flavourSchema } from './flavour';

// ---- Vouchers

const voucherBase = {
  id: z.uuid(),
  code: z.string(),
  rewardTitle: z.string(),
  cafeName: z.string(),
  /** End of its last valid day, India time. The cafe chooses how many days. */
  expiresAt: z.string(),
  /** False when the cafe has no staff PIN: staff then enter the code themselves, with no PIN. */
  staffPinSet: z.boolean(),
  cafeLanguage: languageSchema,
  cafeFlavour: flavourSchema.default(DEFAULT_FLAVOUR),
};

/** A voucher as its winner sees it. One status at a time, each with only its own fields. */
export const voucherSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ACTIVE'), ...voucherBase }),
  z.object({ status: z.literal('PIN_LOCKED'), ...voucherBase, pinLockedUntil: z.string() }),
  z.object({ status: z.literal('REDEEMED'), ...voucherBase, redeemedAt: z.string() }),
  z.object({ status: z.literal('EXPIRED'), ...voucherBase }),
]);
export type Voucher = z.infer<typeof voucherSchema>;

export const redeemPinRequestSchema = z.strictObject({ pin: staffPinSchema });
export type RedeemPinRequest = z.infer<typeof redeemPinRequestSchema>;

// ---- Cafe directory

export const DIRECTORY_PAGE_SIZE = 20;

export const directoryQuerySchema = z.object({
  search: z.string().trim().max(60).default(''),
  city: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;

export const cafeCardSchema = z.object({
  slug: z.string(),
  name: z.string(),
  accent: z.string(),
  /** Path on the API, or null when the cafe has no photo. */
  imagePath: z.string().nullable(),
  area: z.string().nullable(),
  city: z.string(),
  address: z.string(),
  rewardTitle: z.string().nullable(),
  /** False for a cafe that is listed but cannot be played at right now. */
  isOpen: z.boolean(),
});
export type CafeCard = z.infer<typeof cafeCardSchema>;

/** `GET /v1/play/cafes` */
export const directoryResponseSchema = z.object({
  cafes: z.array(cafeCardSchema),
  cities: z.array(cityOptionSchema),
  hasMore: z.boolean(),
});
export type DirectoryResponse = z.infer<typeof directoryResponseSchema>;

// ---- One cafe

export const playableGameSchema = z.object({
  id: gameIdSchema,
  name: z.string(),
  description: z.string(),
  rewardTitle: z.string(),
  /** Whether a round can start now: this player has had their wins or tries today, or today's rewards are all given. */
  status: z.enum(['OPEN', 'WON_TODAY', 'PLAYED_TODAY', 'GONE_TODAY']).default('OPEN'),
});
export type PlayableGame = z.infer<typeof playableGameSchema>;

/**
 * Who is looking: nobody signed in, signed in but new to this cafe, ready to play here, or signed in with an account
 * whose deletion is pending (it can only restore or sign out).
 */
export const VISITOR_STATES = ['SIGNED_OUT', 'NEEDS_CONSENT', 'READY', 'DELETION_PENDING'] as const;
export type VisitorState = (typeof VISITOR_STATES)[number];

/** `GET /v1/play/tenants/:slug` */
export const cafePageSchema = z.object({
  slug: z.string(),
  name: z.string(),
  accent: z.string(),
  language: languageSchema,
  flavour: flavourSchema.default(DEFAULT_FLAVOUR),
  imagePath: z.string().nullable(),
  isOpen: z.boolean(),
  games: z.array(playableGameSchema),
  /** Best score of the day at this cafe, with no name attached. */
  highScoreToday: z.int().nullable(),
  visitor: z.enum(VISITOR_STATES),
  /** YYYY-MM-DD when the account is erased. Set only when `visitor` is DELETION_PENDING. */
  deletionDate: z.string().nullable(),
  /** The signed-in player's newest unredeemed voucher here, so it survives a closed tab. */
  voucher: voucherSchema.nullable(),
});
export type CafePage = z.infer<typeof cafePageSchema>;

// ---- Consent

/** Marketing boxes start unticked and playing never depends on them. The age line does. */
export const consentInputSchema = z.strictObject({
  cafeMarketing: z.boolean(),
  networkMarketing: z.boolean(),
  ageConfirmed: z.literal(true),
  textVersion: z.string().min(1).max(40),
});
export type ConsentInput = z.infer<typeof consentInputSchema>;

// ---- Playing

export const startSessionRequestSchema = z.strictObject({ slug: slugSchema, gameId: gameIdSchema });
export type StartSessionRequest = z.infer<typeof startSessionRequestSchema>;

export const startSessionResponseSchema = z.object({
  sessionToken: z.string(),
  seed: z.string(),
  config: z.record(z.string(), z.unknown()),
});
export type StartSessionResponse = z.infer<typeof startSessionResponseSchema>;

export const completeSessionRequestSchema = z.strictObject({
  sessionToken: z.string().min(1).max(300),
  telemetry: z.unknown(),
});
export type CompleteSessionRequest = z.infer<typeof completeSessionRequestSchema>;

/** `POST /v1/play/sessions/complete`. SOLD_OUT: the line was hit, but the cafe's rewards for today ran out meanwhile. */
export const roundResultSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('WIN'), score: z.int(), highScoreToday: z.int(), voucher: voucherSchema }),
  z.object({ outcome: z.literal('SOLD_OUT'), score: z.int(), highScoreToday: z.int() }),
  z.object({
    outcome: z.literal('LOSS'),
    score: z.int(),
    highScoreToday: z.int(),
    nearMiss: z.boolean(),
    /** False when this was the player's last try of the day. */
    canRetry: z.boolean().default(true),
    consolationText: z.string().nullable(),
  }),
]);
export type RoundResult = z.infer<typeof roundResultSchema>;
