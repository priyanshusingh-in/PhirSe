import { z } from 'zod';
import type { Judgement, Round } from './games';

// Perfect Pour: hold to tip the kettle, let go so the chai stops at the line. Three cups, each faster than the last.
// The level is a closed formula of how long the player held, so the phone draws it and the server recomputes the
// score from the same function. The phone never sends a score.

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const perfectPourConfigSchema = z.strictObject({ difficulty: z.enum(DIFFICULTIES).default('normal') });
export type PerfectPourConfig = z.infer<typeof perfectPourConfigSchema>;

export const CUP_COUNT = 3;
/** The stream grows to full flow over this long after the press. */
export const RAMP_MS = 260;
/** The stream thins out over this long after the release. */
export const DRIP_MS = 220;
/** Pause between two cups; a press inside it does nothing. */
export const SETTLE_MS = 900;
/** Holding longer than this overflows every cup, so the pour ends by itself. */
export const MAX_HOLD_MS = 6_000;
/** Level error, as a share of the cup, that scores zero. */
const ZERO_SCORE_ERROR = 0.2;
const NEAR_MISS_POINTS = 8;

const LEVELS = {
  easy: { rate: 0.26, winScore: 70 },
  normal: { rate: 0.32, winScore: 80 },
  hard: { rate: 0.4, winScore: 88 },
} as const satisfies Record<Difficulty, { rate: number; winScore: number }>;

export interface Cup {
  /** Where the line is, 0 (bottom) to 1 (rim). */
  target: number;
  /** Cupfuls per second at full flow. */
  rate: number;
}

/** Mulberry32: a small seeded generator, the same on every phone and on the server. */
function randomFrom(seed: string): () => number {
  let state = parseInt(seed, 16) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The three cups of a round. `seed` is 8 hex digits. */
export function cupsFor(seed: string, config: PerfectPourConfig): Cup[] {
  const random = randomFrom(seed);
  const { rate } = LEVELS[config.difficulty];
  return Array.from({ length: CUP_COUNT }, (_, index) => ({
    target: 0.55 + 0.33 * random(),
    rate: rate + 0.05 * index + 0.04 * random(),
  }));
}

/** Chai in the cup while the player is still holding. */
export function levelWhileHolding(cup: Cup, heldMs: number): number {
  const effectiveMs = heldMs <= RAMP_MS ? (heldMs * heldMs) / (2 * RAMP_MS) : heldMs - RAMP_MS / 2;
  return (cup.rate * effectiveMs) / 1000;
}

/** Chai in the cup `sinceReleaseMs` after letting go. The last drops still count. */
export function levelAfterRelease(cup: Cup, holdMs: number, sinceReleaseMs: number): number {
  const flow = (cup.rate * Math.min(1, holdMs / RAMP_MS)) / 1000;
  const t = Math.min(sinceReleaseMs, DRIP_MS);
  return levelWhileHolding(cup, holdMs) + flow * (t - (t * t) / (2 * DRIP_MS));
}

/** 0 to 100 for one cup. An overflowing cup scores nothing. */
export function cupScore(cup: Cup, holdMs: number): number {
  const level = levelAfterRelease(cup, holdMs, DRIP_MS);
  if (level > 1) return 0;
  return Math.max(0, Math.round(100 * (1 - Math.abs(level - cup.target) / ZERO_SCORE_ERROR)));
}

export const winScoreFor = (config: PerfectPourConfig): number => LEVELS[config.difficulty].winScore;

export const perfectPourTelemetrySchema = z.strictObject({
  /** One pour per cup: when the press began (since the round started) and how long it was held. */
  pours: z
    .array(z.strictObject({ startMs: z.int().min(0).max(1_800_000), holdMs: z.int().min(1).max(MAX_HOLD_MS) }))
    .length(CUP_COUNT),
});
export type PerfectPourTelemetry = z.infer<typeof perfectPourTelemetrySchema>;

/** Clock rounding on the phone, and the most a phone may be ahead of the server's clock. */
const GAP_SLACK_MS = 5;
const CLOCK_SLACK_MS = 1_000;

/** Score a round, or say why it could not have been played by a person on a real clock. */
export function judgePerfectPour({ seed, config, telemetry, elapsedMs }: Round): Judgement {
  const parsed = perfectPourTelemetrySchema.safeParse(telemetry);
  if (!parsed.success) return { kind: 'cheat', reason: 'MALFORMED_TELEMETRY' };
  const { pours } = parsed.data;
  const settings = perfectPourConfigSchema.parse(config);

  let previousEnd = -SETTLE_MS;
  for (const pour of pours) {
    if (pour.startMs < previousEnd + SETTLE_MS - GAP_SLACK_MS) return { kind: 'cheat', reason: 'POURS_OVERLAP' };
    previousEnd = pour.startMs + pour.holdMs;
  }
  if (previousEnd > elapsedMs + CLOCK_SLACK_MS) return { kind: 'cheat', reason: 'FASTER_THAN_CLOCK' };

  const cups = cupsFor(seed, settings);
  const levels = cups.map((cup, i) => levelAfterRelease(cup, pours[i]?.holdMs ?? 0, DRIP_MS));
  // One millisecond moves the level by about 0.0003. Three pours this close to the line come from a script.
  if (levels.every((level, i) => Math.abs(level - (cups[i]?.target ?? 0)) < 0.0002)) {
    return { kind: 'cheat', reason: 'INHUMAN_PRECISION' };
  }

  const total = cups.reduce((sum, cup, i) => sum + cupScore(cup, pours[i]?.holdMs ?? 0), 0);
  const score = Math.round(total / CUP_COUNT);
  const winScore = winScoreFor(settings);
  return { kind: 'valid', score, won: score >= winScore, nearMiss: score < winScore && score >= winScore - NEAR_MISS_POINTS };
}
