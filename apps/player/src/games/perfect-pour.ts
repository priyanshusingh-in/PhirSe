import {
  CUP_COUNT,
  DRIP_MS,
  MAX_HOLD_MS,
  SETTLE_MS,
  cupScore,
  cupsFor,
  levelAfterRelease,
  levelWhileHolding,
  perfectPourConfigSchema,
  winScoreFor,
  type GameHandle,
  type GameModule,
  type GameOptions,
} from '@phirse/shared';
import { blip, buzz, setMuted } from '../sound';
import { HEIGHT, WIDTH, drawScene } from './perfect-pour-draw';

/** How long the kettle takes to tip over. */
const TILT_MS = 150;

const EN = {
  aria: 'Hold to pour, let go at the line',
  cup: (cup: string, total: string) => `Cup ${cup} of ${total}: hold to pour, let go at the line.`,
  points: (score: string) => `${score} ${score === '1' ? 'point' : 'points'}`,
  overflow: 'Overflow',
  perfect: 'Perfect',
  great: 'Great',
  good: 'Good',
  missed: 'Missed',
  goal: (score: string) => `Average ${score} or more to win`,
  soFar: (score: string) => `Average so far: ${score}`,
};

const COPY: Record<'en' | 'hi', typeof EN> = {
  en: EN,
  hi: {
    aria: 'दबाकर रखें, लाइन पर छोड़ें',
    cup: (cup, total) => `कप ${cup} / ${total}: दबाकर रखें, लाइन पर छोड़ें।`,
    points: (score) => `${score} अंक`,
    overflow: 'छलक गया',
    perfect: 'बिल्कुल सही',
    great: 'बहुत बढ़िया',
    good: 'अच्छा',
    missed: 'चूक गए',
    goal: (score) => `जीतने के लिए औसत ${score} या ज़्यादा`,
    soFar: (score) => `अब तक औसत: ${score}`,
  },
};

/** One word for a cup: `level` is where the chai came to rest. */
export function pourWord(level: number, score: number, language: 'en' | 'hi'): string {
  const copy = COPY[language];
  if (level > 1) return copy.overflow;
  if (score >= 95) return copy.perfect;
  if (score >= 80) return copy.great;
  return score >= 50 ? copy.good : copy.missed;
}

export const goalLine = (winScore: number, language: 'en' | 'hi'): string => COPY[language].goal(String(winScore));

/** Hold to pour, let go at the line. The level is the shared formula of the hold time, so the server agrees. */
function mount(host: HTMLElement, options: GameOptions): GameHandle {
  const config = perfectPourConfigSchema.parse(options.config);
  const cups = cupsFor(options.seed, config);
  const copy = COPY[options.language];
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'button');
  canvas.setAttribute('aria-label', copy.aria);
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.setAttribute('role', 'status');
  const goal = document.createElement('p');
  goal.className = 'hint game-goal';
  host.append(canvas, hint, goal);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = WIDTH * dpr;
  canvas.height = HEIGHT * dpr;
  const context = canvas.getContext('2d');
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const startedAt = performance.now();
  const pours: { startMs: number; holdMs: number }[] = [];
  const scores: number[] = [];
  let pressedAt: number | null = null;
  let releasedAt: number | null = null;
  let holdMs = 0;
  let word = '';
  let frame = 0;
  let done = false;
  const say = (text: string) => {
    hint.textContent = text;
  };
  const prompt = () => {
    say(copy.cup(String(pours.length + 1), String(CUP_COUNT)));
  };
  const showGoal = () => {
    const lines = [goalLine(winScoreFor(config), options.language)];
    if (scores.length >= 2) {
      const average = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
      lines.push(copy.soFar(String(average)));
    }
    goal.textContent = lines.join('\n');
  };

  function press(): void {
    const now = performance.now();
    if (done || pressedAt !== null || (releasedAt !== null && now - releasedAt < SETTLE_MS)) return;
    pressedAt = now;
    releasedAt = null;
    blip(220);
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
    word = pourWord(levelAfterRelease(cup, holdMs, DRIP_MS), score, options.language);
    scores.push(score);
    say(`${word}, ${copy.points(String(score))}`);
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
      prompt();
    }
    const current = pressedAt === null && releasedAt !== null ? pours.length - 1 : pours.length;
    const cup = cups[current];
    if (context && cup) {
      let level = 0;
      let tilt = 0;
      let stream = 0;
      if (pressedAt !== null) {
        const held = now - pressedAt;
        level = levelWhileHolding(cup, held);
        tilt = still ? 1 : Math.min(1, held / TILT_MS);
        stream = 8;
      } else if (releasedAt !== null) {
        const since = now - releasedAt;
        level = levelAfterRelease(cup, holdMs, Math.min(since, DRIP_MS));
        if (since < DRIP_MS) {
          tilt = 1;
          stream = 8 * (1 - since / DRIP_MS);
        }
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawScene(context, {
        level,
        target: cup.target,
        accent: options.accent,
        tilt,
        stream,
        time: now,
        rippling: !still && (pressedAt !== null || releasedAt !== null),
        steaming: !still,
        scores,
        current,
        cupCount: CUP_COUNT,
        result: releasedAt === null ? null : { points: String(scores[current] ?? 0), word },
      });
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
  canvas.focus();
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
