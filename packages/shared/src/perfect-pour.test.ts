import { describe, expect, it } from 'vitest';
import {
  CUP_COUNT,
  DIFFICULTIES,
  DRIP_MS,
  GAME_RULES,
  MAX_HOLD_MS,
  RAMP_MS,
  SETTLE_MS,
  cupScore,
  cupsFor,
  judgePerfectPour,
  levelAfterRelease,
  levelWhileHolding,
  perfectPourConfigSchema,
  winScoreFor,
  type Cup,
  type Difficulty,
} from './index';

const SEED = '1a2b3c4d';

const finalLevel = (cup: Cup, holdMs: number): number => levelAfterRelease(cup, holdMs, DRIP_MS);

/** The whole-millisecond hold that leaves the cup closest to `level`. */
function holdFor(cup: Cup, level: number): number {
  let best = 1;
  for (let holdMs = 2; holdMs <= MAX_HOLD_MS; holdMs += 1) {
    if (Math.abs(finalLevel(cup, holdMs) - level) < Math.abs(finalLevel(cup, best) - level)) best = holdMs;
  }
  return best;
}

/** A round a person could have played: each pour `miss` of a cup short of the line, with a pause between cups. */
function round(miss: number, difficulty: Difficulty = 'normal', seed = SEED) {
  let startMs = 500;
  const pours = cupsFor(seed, { difficulty }).map((cup) => {
    const pour = { startMs, holdMs: holdFor(cup, cup.target - miss) };
    startMs += pour.holdMs + DRIP_MS + SETTLE_MS;
    return pour;
  });
  return { seed, config: { difficulty }, telemetry: { pours }, elapsedMs: startMs };
}

describe('cups', () => {
  it('are the same for the same seed and different for another', () => {
    expect(cupsFor(SEED, { difficulty: 'normal' })).toEqual(cupsFor(SEED, { difficulty: 'normal' }));
    expect(cupsFor('00000001', { difficulty: 'normal' })).not.toEqual(cupsFor(SEED, { difficulty: 'normal' }));
  });

  it('are three, each with its line inside the cup and a faster pour than the one before', () => {
    for (const difficulty of DIFFICULTIES) {
      for (let n = 0; n < 200; n += 1) {
        const cups = cupsFor(n.toString(16).padStart(8, '0'), { difficulty });
        expect(cups).toHaveLength(CUP_COUNT);
        for (const [index, cup] of cups.entries()) {
          expect(cup.target).toBeGreaterThanOrEqual(0.55);
          expect(cup.target).toBeLessThan(0.88);
          if (index > 0) expect(cup.rate).toBeGreaterThan(cups[index - 1]?.rate ?? Infinity);
        }
      }
    }
  });

  it('fill without a jump when the flow reaches full strength, and the last drops still count', () => {
    const cup = { target: 0.7, rate: 0.3 };
    expect(levelWhileHolding(cup, RAMP_MS + 1) - levelWhileHolding(cup, RAMP_MS)).toBeLessThan(0.001);
    expect(levelAfterRelease(cup, 1000, 0)).toBeCloseTo(levelWhileHolding(cup, 1000), 10);
    expect(finalLevel(cup, 1000)).toBeGreaterThan(levelWhileHolding(cup, 1000));
    expect(levelAfterRelease(cup, 1000, DRIP_MS * 10)).toBeCloseTo(finalLevel(cup, 1000), 10);
  });

  it('score 100 on the line, less the further off, and nothing when they overflow', () => {
    const cup = { target: 0.7, rate: 0.3 };
    expect(cupScore(cup, holdFor(cup, 0.7))).toBe(100);
    expect(cupScore(cup, holdFor(cup, 0.6))).toBe(50);
    expect(cupScore(cup, holdFor(cup, 0.4))).toBe(0);
    expect(cupScore({ target: 0.95, rate: 0.3 }, holdFor({ target: 0.95, rate: 0.3 }, 1.01))).toBe(0);
  });
});

describe('judging a round', () => {
  it.each(DIFFICULTIES)('wins on %s when every cup is close to the line', (difficulty) => {
    const judged = judgePerfectPour(round(0.01, difficulty));
    expect(judged).toMatchObject({ kind: 'valid', won: true, nearMiss: false });
    if (judged.kind === 'valid') expect(judged.score).toBeGreaterThanOrEqual(winScoreFor({ difficulty }));
  });

  it('asks more of the player the harder it is', () => {
    expect(winScoreFor({ difficulty: 'easy' })).toBeLessThan(winScoreFor({ difficulty: 'normal' }));
    expect(winScoreFor({ difficulty: 'normal' })).toBeLessThan(winScoreFor({ difficulty: 'hard' }));
  });

  it('calls a round just short of the line a near miss, and a poor one a plain loss', () => {
    expect(judgePerfectPour(round(0.048))).toMatchObject({ kind: 'valid', won: false, nearMiss: true });
    expect(judgePerfectPour(round(0.1))).toMatchObject({ kind: 'valid', score: 50, won: false, nearMiss: false });
  });

  it('uses the normal difficulty when the cafe set none', () => {
    const played = round(0.01);
    expect(judgePerfectPour({ ...played, config: {} })).toEqual(judgePerfectPour(played));
  });

  it.each([
    ['nothing', undefined],
    ['two pours', { pours: [{ startMs: 0, holdMs: 100 }, { startMs: 5000, holdMs: 100 }] }],
    ['a score', { ...round(0.01).telemetry, score: 100 }],
    ['a hold longer than the limit', { pours: round(0.01).telemetry.pours.map((p) => ({ ...p, holdMs: MAX_HOLD_MS + 1 })) }],
    ['a fraction of a millisecond', { pours: round(0.01).telemetry.pours.map((p) => ({ ...p, holdMs: p.holdMs + 0.5 })) }],
  ])('refuses telemetry that is %s', (_case, telemetry) => {
    expect(judgePerfectPour({ ...round(0.01), telemetry })).toEqual({ kind: 'cheat', reason: 'MALFORMED_TELEMETRY' });
  });

  it('refuses a pour that starts before the last cup has settled', () => {
    const played = round(0.01);
    const [first, second, third] = played.telemetry.pours;
    if (!first || !second || !third) throw new Error('three pours');
    const early = { ...second, startMs: first.startMs + first.holdMs + SETTLE_MS - 100 };
    expect(judgePerfectPour({ ...played, telemetry: { pours: [first, early, third] } })).toEqual({
      kind: 'cheat',
      reason: 'POURS_OVERLAP',
    });
  });

  it('refuses a round that took longer to play than the server saw go by', () => {
    const played = round(0.01);
    expect(judgePerfectPour({ ...played, elapsedMs: 2000 })).toEqual({ kind: 'cheat', reason: 'FASTER_THAN_CLOCK' });
  });

  it('refuses three pours that each stop exactly on the line', () => {
    // On easy one millisecond moves the level by 0.0004 at most, so the closest hold is within 0.0002.
    expect(judgePerfectPour(round(0, 'easy'))).toEqual({ kind: 'cheat', reason: 'INHUMAN_PRECISION' });
  });

  it('has rules for the launch game and none for a game that has no module', () => {
    expect(GAME_RULES['perfect-pour']?.judge(round(0.01))).toEqual(judgePerfectPour(round(0.01)));
    expect(GAME_RULES['chai-catch']).toBeUndefined();
    expect(perfectPourConfigSchema.safeParse({ difficulty: 'impossible' }).success).toBe(false);
    expect(perfectPourConfigSchema.safeParse({ speed: 2 }).success).toBe(false);
  });
});
