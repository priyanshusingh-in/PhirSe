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
  type GameHandle,
  type GameModule,
  type GameOptions,
} from '@phirse/shared';
import { blip, buzz, setMuted } from '../sound';

const EN = {
  aria: 'Hold to pour, let go at the line',
  cup: (cup: string, total: string) => `Cup ${cup} of ${total}: hold to pour, let go at the line.`,
  points: (score: string) => `${score} points`,
};

const COPY: Record<'en' | 'hi', typeof EN> = {
  en: EN,
  hi: {
    aria: 'दबाकर रखें, लाइन पर छोड़ें',
    cup: (cup, total) => `कप ${cup} / ${total}: दबाकर रखें, लाइन पर छोड़ें।`,
    points: (score) => `${score} अंक`,
  },
};

/** Hold to pour, let go at the line. The level is the shared formula of the hold time, so the server agrees. */
function mount(host: HTMLElement, options: GameOptions): GameHandle {
  const cups = cupsFor(options.seed, perfectPourConfigSchema.parse(options.config));
  const copy = COPY[options.language];
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'button');
  canvas.setAttribute('aria-label', copy.aria);
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.setAttribute('role', 'status');
  host.append(canvas, hint);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [width, height] = [320, 400];
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const context = canvas.getContext('2d');

  const startedAt = performance.now();
  const pours: { startMs: number; holdMs: number }[] = [];
  let pressedAt: number | null = null;
  let releasedAt: number | null = null;
  let holdMs = 0;
  let frame = 0;
  let done = false;
  const say = (text: string) => {
    hint.textContent = text;
  };
  const prompt = () => {
    say(copy.cup(String(pours.length + 1), String(CUP_COUNT)));
  };

  function press(): void {
    const now = performance.now();
    if (done || pressedAt !== null || (releasedAt !== null && now - releasedAt < SETTLE_MS)) return;
    pressedAt = now;
    releasedAt = null;
    blip(220);
  }

  function release(): void {
    if (pressedAt === null) return;
    const now = performance.now();
    holdMs = Math.min(MAX_HOLD_MS, Math.max(1, Math.round(now - pressedAt)));
    pours.push({ startMs: Math.round(pressedAt - startedAt), holdMs });
    pressedAt = null;
    releasedAt = now;
    const cup = cups[pours.length - 1];
    const score = cup ? cupScore(cup, holdMs) : 0;
    say(copy.points(String(score)));
    blip(score >= 80 ? 660 : 330, 0.25);
    buzz(score >= 80 ? 60 : 20);
  }

  function draw(): void {
    const now = performance.now();
    if (pressedAt !== null && now - pressedAt >= MAX_HOLD_MS) release();
    if (releasedAt !== null && now - releasedAt >= SETTLE_MS && !done) {
      if (pours.length === CUP_COUNT) {
        done = true;
        options.onFinish({ pours });
      } else {
        releasedAt = null;
        holdMs = 0;
        prompt();
      }
    }
    const cup = cups[Math.min(pressedAt === null && releasedAt !== null ? pours.length - 1 : pours.length, CUP_COUNT - 1)];
    if (context && cup) {
      let level = 0;
      if (pressedAt !== null) level = levelWhileHolding(cup, now - pressedAt);
      else if (releasedAt !== null) level = levelAfterRelease(cup, holdMs, Math.min(now - releasedAt, DRIP_MS));
      const [left, top, wide, tall] = [70, 80, 180, 270];
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = '#8F4A0E';
      context.fillRect(left, top + tall * (1 - Math.min(1, level)), wide, tall * Math.min(1, level));
      if (pressedAt !== null) context.fillRect(width / 2 - 4, 20, 8, top + tall * (1 - Math.min(1, level)) - 20);
      context.strokeStyle = '#18181B';
      context.lineWidth = 4;
      context.strokeRect(left, top, wide, tall);
      context.fillStyle = options.accent;
      context.fillRect(left - 24, top + tall * (1 - cup.target) - 3, wide + 48, 6);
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
