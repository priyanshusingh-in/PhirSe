import {
  CUP_COUNT,
  DRIP_MS,
  MAX_HOLD_MS,
  SETTLE_MS,
  cupScore,
  cupsFor,
  FLAVOUR_LINES,
  levelAfterRelease,
  levelWhileHolding,
  perfectPourConfigSchema,
  winScoreFor,
  type Flavour,
  type GameHandle,
  type GameModule,
  type GameOptions,
} from '@phirse/shared';
import { blip, buzz, setMuted } from '../sound';
import { HEIGHT, WIDTH, drawScene, loadArt, type Scene } from './perfect-pour-draw';

const COPY = {
  aria: 'Hold to pour, let go just before the line',
  cup: (cup: string, total: string) => `Cup ${cup} of ${total}: hold to pour, let go just before the line.`,
  points: (score: string) => `${score} ${score === '1' ? 'point' : 'points'}`,
  good: 'Good',
  missed: 'Missed',
  onLine: 'Right on the line',
  under: 'A little under',
  wayUnder: 'Too little',
  over: 'A little over',
  wayOver: 'Too much',
  sooner: 'Let go sooner',
  goal: (score: string) => `Average ${score} or more to win`,
  soFar: (score: string) => `Average so far: ${score}`,
  wins: (score: string) => `Average ${score} wins`,
  need: (score: string) => `Need ${score} on this cup`,
  safe: 'You have it. Finish the cup',
  hold: 'HOLD',
  caption: 'Let go just before the line',
};

/** A cheer for a cup, in the cafe's flavour: `level` is where the chai came to rest. */
export function pourWord(level: number, score: number, flavour: Flavour): string {
  const lines = FLAVOUR_LINES[flavour];
  if (level > 1) return lines.overflow;
  if (score >= 95) return lines.perfect;
  if (score >= 80) return lines.great;
  return score >= 50 ? COPY.good : COPY.missed;
}

/** What to change on the next cup: which side of the line the chai came to rest, and by how much. */
export function pourTip(level: number, target: number): string {
  if (level > 1) return COPY.sooner;
  const off = level - target;
  if (Math.abs(off) <= 0.012) return COPY.onLine;
  if (off < 0) return off < -0.1 ? COPY.wayUnder : COPY.under;
  return off > 0.1 ? COPY.wayOver : COPY.over;
}

export const goalLine = (winScore: number): string => COPY.goal(String(winScore));

/** The least the last cup must score for the rounded average to reach `winScore`. Below 1: already won. Above 100: gone. */
export const needOnLastCup = (sumSoFar: number, winScore: number): number => Math.ceil(CUP_COUNT * (winScore - 0.5) - sumSoFar);

/** Hold to pour, let go just before the line. The level is the shared formula of the hold time, so the server agrees. */
function mount(host: HTMLElement, options: GameOptions): GameHandle {
  const config = perfectPourConfigSchema.parse(options.config);
  const cups = cupsFor(options.seed, config);
  const winScore = winScoreFor(config);
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'button');
  canvas.setAttribute('aria-label', COPY.aria);
  // The canvas shows all of this; these two say it to a screen reader.
  const hint = document.createElement('p');
  hint.className = 'sr-only';
  hint.setAttribute('role', 'status');
  const goal = document.createElement('p');
  goal.className = 'sr-only game-goal';
  host.append(canvas, hint, goal);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = WIDTH * dpr;
  canvas.height = HEIGHT * dpr;
  const context = canvas.getContext('2d');
  const art = loadArt();
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const startedAt = performance.now();
  const pours: { startMs: number; holdMs: number }[] = [];
  const scores: number[] = [];
  let pressedAt: number | null = null;
  let releasedAt: number | null = null;
  let cupSince = startedAt;
  let holdMs = 0;
  let shown: Omit<NonNullable<Scene['result']>, 'age'> | null = null;
  let frame = 0;
  let done = false;
  const say = (text: string) => {
    hint.textContent = text;
  };
  const prompt = () => {
    say(COPY.cup(String(pours.length + 1), String(CUP_COUNT)));
  };
  const sum = () => scores.reduce((total, score) => total + score, 0);
  const showGoal = () => {
    const lines = [goalLine(winScore)];
    if (scores.length >= 2) lines.push(COPY.soFar(String(Math.round(sum() / scores.length))));
    goal.textContent = lines.join('\n');
  };
  /** What it takes to win, said as sharply as the cups played so far allow. */
  const stake = (current: number): string => {
    if (current === CUP_COUNT - 1 && scores.length === CUP_COUNT - 1) {
      const need = needOnLastCup(sum(), winScore);
      if (need <= 0) return COPY.safe;
      if (need <= 100) return COPY.need(String(need));
    }
    return COPY.wins(String(winScore));
  };

  function press(): void {
    const now = performance.now();
    if (done || pressedAt !== null || (releasedAt !== null && now - releasedAt < SETTLE_MS)) return;
    pressedAt = now;
    releasedAt = null;
    blip(220);
    buzz(10);
  }

  function release(): void {
    if (done || pressedAt === null) return;
    const now = performance.now();
    holdMs = Math.min(MAX_HOLD_MS, Math.max(1, Math.round(now - pressedAt)));
    pours.push({ startMs: Math.round(pressedAt - startedAt), holdMs });
    pressedAt = null;
    releasedAt = now;
    const cup = cups[pours.length - 1];
    if (!cup) return;
    const score = cupScore(cup, holdMs);
    const level = levelAfterRelease(cup, holdMs, DRIP_MS);
    const word = pourWord(level, score, options.flavour);
    const tip = pourTip(level, cup.target);
    shown = { word, tip, score, spilled: level > 1, points: COPY.points(String(score)) };
    scores.push(score);
    say(`${word}, ${shown.points}`);
    showGoal();
    blip(score >= 80 ? 660 : 330, 0.25);
    if (score >= 95) blip(990, 0.4);
    buzz(score >= 80 ? 60 : 20);
  }

  function draw(): void {
    const now = performance.now();
    if (pressedAt !== null && now - pressedAt >= MAX_HOLD_MS) release();
    if (releasedAt !== null && now - releasedAt >= SETTLE_MS) {
      if (pours.length === CUP_COUNT) {
        done = true;
        options.onFinish({ pours });
        return;
      }
      releasedAt = null;
      holdMs = 0;
      cupSince = now;
      prompt();
    }
    const current = pressedAt === null && releasedAt !== null ? pours.length - 1 : pours.length;
    const cup = cups[current];
    if (context && cup) {
      let level = 0;
      let stream = 0;
      if (pressedAt !== null) {
        level = levelWhileHolding(cup, now - pressedAt);
        stream = 11;
      } else if (releasedAt !== null) {
        const since = now - releasedAt;
        level = levelAfterRelease(cup, holdMs, Math.min(since, DRIP_MS));
        if (since < DRIP_MS) stream = 11 * (1 - since / DRIP_MS);
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawScene(
        context,
        {
          level,
          target: cup.target,
          time: now,
          still,
          pressed: pressedAt !== null,
          stream,
          pourAge: pressedAt === null ? null : now - pressedAt,
          restAge: releasedAt === null ? null : now - releasedAt,
          cupAge: now - cupSince,
          scores,
          current,
          cupCount: CUP_COUNT,
          prize: options.reward,
          goal: stake(current),
          button: COPY.hold,
          caption: releasedAt === null ? COPY.caption : '',
          result: releasedAt === null || !shown ? null : { ...shown, age: now - releasedAt },
        },
        art,
      );
    }
    frame = requestAnimationFrame(draw);
  }

  canvas.onpointerdown = (event) => {
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    press();
  };
  canvas.onpointerup = release;
  canvas.onpointercancel = release;
  canvas.onkeydown = (event) => {
    if (event.code === 'Space' && !event.repeat) press();
    if (event.code === 'Space') event.preventDefault();
  };
  canvas.onkeyup = (event) => {
    if (event.code === 'Space') release();
  };

  setMuted(options.muted);
  prompt();
  showGoal();
  canvas.focus({ preventScroll: true });
  draw();

  return {
    setMuted,
    destroy() {
      done = true;
      cancelAnimationFrame(frame);
      host.replaceChildren();
    },
  };
}

export const perfectPour: GameModule<HTMLElement> = { mount };
