import { DRIP_MS } from '@phirse/shared';

// What the game looks like (docs/GAME_DESIGN.md). No state of its own: every frame is drawn from a `Scene`.
// The level maps linearly to height (0 is the glass floor, 1 the rim), so the line and the chai always agree.

export const WIDTH = 360;
export const HEIGHT = 560;

const INK = '#1B120C';
const CREAM = '#FFF4DF';
const PAPER = '#FFFDF8';
const GREEN = '#155E4B';
const ORANGE = '#F28C28';
const GOLD = '#FFD34D';
const CORAL = '#FF8A65';
const CHAI = '#D98E45';
const CHAI_SHADE = '#B97230';
const FROTH = '#F4C886';
const WOOD = '#A45627';
const WOOD_LIGHT = '#CC7C3F';
const FONT = '"Baloo 2", "Plus Jakarta Sans", sans-serif';

const COUNTER = 420;
const GLASS = { x: 126, top: 214, bottom: 424, wide: 164, narrow: 120 };
const FLOOR = GLASS.bottom - 16;
const yAt = (level: number): number => FLOOR - (FLOOR - GLASS.top) * level;
const BUTTON = { x: 180, y: 486, radius: 50 };
/** The tip of the spout while the kettle is pouring. */
const SPOUT = { x: 182, y: 177 };

export interface Art {
  pouring: HTMLImageElement;
  cheering: HTMLImageElement;
}

export function loadArt(): Art {
  const image = (name: string) => Object.assign(new Image(), { src: `/art/chotu-${name}.webp` });
  return { pouring: image('pour'), cheering: image('celebrate') };
}

const ready = (image: HTMLImageElement): boolean => image.complete && image.naturalWidth > 0;

// Motion only decorates: the chai's height is always the true level, so what the eye sees is what gets scored.
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const easeOut = (t: number): number => 1 - (1 - clamp(t)) ** 3;
/** Past the mark and back, for things that pop in. */
const easeOutBack = (t: number): number => 1 + 2.7 * (clamp(t) - 1) ** 3 + 1.7 * (clamp(t) - 1) ** 2;
/** How far the surface rocks: most while pouring, dying away after. */
const swell = (scene: Scene): number => {
  if (scene.still || scene.level <= 0 || scene.level >= 0.97) return 0;
  if (scene.pourAge !== null) return 4;
  return scene.restAge === null ? 0 : 5 * Math.exp(-scene.restAge / 260);
};

export interface Scene {
  level: number;
  target: number;
  /** Milliseconds, for everything that moves by itself. */
  time: number;
  /** The customer asked for less motion. */
  still: boolean;
  pressed: boolean;
  /** Width of the stream in pixels, 0 when nothing flows. */
  stream: number;
  /** Milliseconds since the press while holding, since the release while the cup rests, and since this glass arrived. */
  pourAge: number | null;
  restAge: number | null;
  cupAge: number;
  /** Points of the finished cups, in order. */
  scores: readonly number[];
  /** The cup being played or just shown. */
  current: number;
  cupCount: number;
  /** What is at stake, and what it takes. */
  prize: string;
  goal: string;
  button: string;
  caption: string;
  result: { word: string; points: string; tip: string; score: number; spilled: boolean; age: number } | null;
}

export function drawScene(context: CanvasRenderingContext2D, scene: Scene, art: Art): void {
  context.clearRect(0, 0, WIDTH, HEIGHT);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  drawStall(context);
  drawStrip(context, scene);
  drawCups(context, scene);
  drawMascot(context, scene, art);

  context.save();
  const spilled = scene.result?.spilled === true;
  // The next glass slides along the counter; a spilled one shudders.
  if (!scene.still && scene.scores.length > 0 && scene.restAge === null && scene.pourAge === null) {
    context.translate(-(1 - easeOut(scene.cupAge / 320)) * 220, 0);
  }
  if (spilled && !scene.still && scene.result && scene.result.age < 300) context.translate(Math.sin(scene.result.age / 18) * 5, 0);
  drawGlass(context, scene);
  if (scene.stream > 0) drawStream(context, scene);
  drawRim(context);
  if (spilled) drawSpill(context);
  context.restore();

  drawLine(context, scene.target);
  if (scene.result) drawResult(context, scene, scene.result);
  drawButton(context, scene);
}

function box(context: CanvasRenderingContext2D, x: number, y: number, wide: number, tall: number, radius: number, fill: string): void {
  context.beginPath();
  context.roundRect(x, y, wide, tall, radius);
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 2.5;
  context.strokeStyle = INK;
  context.stroke();
}

/** Text that shrinks until it fits, so a long reward or a long Hindi word never runs off its place. */
function write(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  { most = WIDTH, align = 'center', outline = false }: { most?: number; align?: CanvasTextAlign; outline?: boolean } = {},
): void {
  let fitted = size;
  do {
    context.font = `800 ${String(fitted)}px ${FONT}`;
    fitted -= 1;
  } while (fitted > 9 && context.measureText(text).width > most);
  context.textAlign = align;
  context.textBaseline = 'middle';
  if (outline) {
    context.strokeStyle = INK;
    context.lineWidth = fitted / 5;
    context.strokeText(text, x, y + fitted / 13);
    context.strokeText(text, x, y);
  }
  context.fillStyle = color;
  context.fillText(text, x, y);
}

/** The tiled wall of a chai stall and its wooden counter. */
function drawStall(context: CanvasRenderingContext2D): void {
  context.fillStyle = CREAM;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.strokeStyle = '#F1DFBC';
  context.lineWidth = 1.5;
  context.beginPath();
  for (let y = 108, row = 0; y < COUNTER; y += 44, row += 1) {
    context.moveTo(0, y);
    context.lineTo(WIDTH, y);
    for (let x = row % 2 ? 0 : 22; x < WIDTH; x += 44) {
      context.moveTo(x, y);
      context.lineTo(x, Math.min(COUNTER, y + 44));
    }
  }
  context.stroke();
  context.fillStyle = WOOD;
  context.fillRect(0, COUNTER, WIDTH, HEIGHT - COUNTER);
  context.fillStyle = WOOD_LIGHT;
  context.fillRect(0, COUNTER, WIDTH, 20);
  context.fillStyle = INK;
  context.fillRect(0, COUNTER - 2, WIDTH, 3.5);
  context.fillRect(0, COUNTER + 20, WIDTH, 3);
  context.fillStyle = '#00000030';
  context.beginPath();
  context.ellipse(GLASS.x, GLASS.bottom + 2, 76, 8, 0, 0, Math.PI * 2);
  context.fill();
}

/** The reward and the goal, always in sight. */
function drawStrip(context: CanvasRenderingContext2D, scene: Scene): void {
  box(context, 12, 6, WIDTH - 24, 40, 12, PAPER);
  writePrize(context, scene.prize);
  write(context, scene.goal, WIDTH - 26, 27, 13, INK, { most: 120, align: 'right' });
}

/** The cafe's own words for the reward: one line, or two when long, cut with an ellipsis if still too long. */
function writePrize(context: CanvasRenderingContext2D, prize: string): void {
  const most = 180;
  const width = (text: string) => context.measureText(text).width;
  context.font = `800 13px ${FONT}`;
  if (width(prize) <= most) {
    write(context, prize, 26, 27, 16, GREEN, { most, align: 'left' });
    return;
  }
  const words = prize.split(' ');
  let first = words.shift() ?? '';
  while (words.length > 0 && width(`${first} ${words[0] ?? ''}`) <= most) first += ` ${words.shift() ?? ''}`;
  let second = words.join(' ');
  if (width(second) > most) {
    while (second.length > 1 && width(`${second}…`) > most) second = second.slice(0, -1);
    second = `${second.trimEnd()}…`;
  }
  write(context, first, 26, 18, 13, GREEN, { most, align: 'left' });
  write(context, second, 26, 35, 13, GREEN, { most, align: 'left' });
}

function glassPath(context: CanvasRenderingContext2D, x: number, top: number, bottom: number, wide: number, narrow: number, round: number): void {
  context.beginPath();
  context.moveTo(x - wide / 2, top);
  context.lineTo(x - narrow / 2, bottom - round);
  context.quadraticCurveTo(x - narrow / 2, bottom, x - narrow / 2 + round, bottom);
  context.lineTo(x + narrow / 2 - round, bottom);
  context.quadraticCurveTo(x + narrow / 2, bottom, x + narrow / 2, bottom - round);
  context.lineTo(x + wide / 2, top);
}

/** One small glass per cup of the round: filled and scored once played. */
function drawCups(context: CanvasRenderingContext2D, scene: Scene): void {
  box(context, 108, 52, 144, 52, 14, PAPER);
  for (let index = 0; index < scene.cupCount; index += 1) {
    const x = 136 + index * 44;
    const score = scene.scores[index];
    glassPath(context, x, 58, 82, 22, 16, 4);
    context.save();
    context.clip();
    if (score !== undefined) {
      context.fillStyle = score > 0 ? CHAI : CORAL;
      context.fillRect(x - 12, 64, 24, 20);
    }
    context.restore();
    glassPath(context, x, 58, 82, 22, 16, 4);
    context.lineWidth = 2;
    context.strokeStyle = INK;
    context.stroke();
    write(context, String(score ?? index + 1), x, 94, 12, score === undefined ? '#8A775C' : INK);
    if (index === scene.current) {
      context.beginPath();
      context.moveTo(x - 7, 113);
      context.lineTo(x + 7, 113);
      context.lineTo(x, 105);
      context.closePath();
      context.fillStyle = ORANGE;
      context.fill();
      context.stroke();
    }
  }
}

/** Chotu pours from a crate; he leans in while the customer holds, and cheers a good cup. */
function drawMascot(context: CanvasRenderingContext2D, scene: Scene, art: Art): void {
  box(context, 214, 332, 112, 90, 6, WOOD_LIGHT);
  context.lineWidth = 2;
  context.beginPath();
  for (const y of [362, 392]) {
    context.moveTo(214, y);
    context.lineTo(326, y);
  }
  context.stroke();
  // The cheer waits for the last drop: until then the stream still hangs from the kettle.
  const cheerAge = (scene.restAge ?? 0) - DRIP_MS;
  const cheering = scene.result !== null && scene.result.score >= 80 && cheerAge >= 0;
  // Eases into the pour and back, and breathes while waiting.
  let lean = 0;
  if (scene.pourAge !== null) lean = easeOut(scene.pourAge / 140);
  else if (scene.restAge !== null) lean = 1 - easeOut((scene.restAge - DRIP_MS) / 220);
  const bob = scene.still ? 0 : Math.sin(scene.time / 480) * 2 * (1 - lean);
  if (cheering && ready(art.cheering)) {
    const hop = scene.still ? 0 : Math.abs(Math.sin(cheerAge / 130)) * 12;
    // Never from nothing, so there is no blink between the two drawings.
    const size = 184 * (scene.still ? 1 : 0.6 + 0.4 * easeOutBack(cheerAge / 260));
    context.drawImage(art.cheering, 265 - size / 2, 336 - size - hop, size, size);
    return;
  }
  if (!ready(art.pouring)) return;
  context.save();
  context.translate(266, 225 + bob);
  context.rotate(0.11 * (1 - (scene.still ? Number(scene.pressed) : lean)));
  context.drawImage(art.pouring, -90, -113, 180, 225);
  context.restore();
}

/** The glass and its chai, up to the rim drawn by `drawRim`. */
function drawGlass(context: CanvasRenderingContext2D, scene: Scene): void {
  const { x, top, bottom, wide, narrow } = GLASS;
  const level = Math.min(1, scene.level);
  const surface = yAt(level);
  context.save();
  glassPath(context, x, top, bottom, wide, narrow, 14);
  context.closePath();
  context.fillStyle = '#E4F1EE';
  context.fill();
  context.clip();
  if (level > 0) {
    const rock = swell(scene);
    /** The surface from left to right, `down` pixels below the true level. */
    const wave = (from: number, to: number, down: (at: number) => number) => {
      for (let at = from; at <= to; at += 8) context.lineTo(at, surface + down(at) + rock * Math.sin(at / 17 + scene.time / 95));
    };
    const body = (left: number, color: string) => {
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(left, bottom);
      wave(left, x + wide / 2 + 8, () => 0);
      context.lineTo(x + wide, bottom);
      context.fill();
    };
    body(x - wide / 2 - 8, CHAI);
    body(x + wide * 0.17, CHAI_SHADE);
    // Froth with a scalloped lower edge, riding the surface.
    context.fillStyle = FROTH;
    context.beginPath();
    context.moveTo(x - wide / 2 - 8, surface);
    wave(x - wide / 2 - 8, x + wide / 2 + 8, () => -2);
    for (let edge = wide / 2 + 8, scallop = 0; edge > -wide / 2 - 8; edge -= 24, scallop += 1) {
      const dip = surface + (scallop % 2 ? 24 : 18) + rock * Math.sin((x + edge - 12) / 17 + scene.time / 95);
      context.quadraticCurveTo(x + edge - 12, dip, x + edge - 24, surface + 12);
    }
    context.fill();
    context.fillStyle = '#FFE6B8';
    for (const [dx, dy, radius] of [[-48, 7, 4], [-20, 4, 2.5], [10, 9, 5], [36, 5, 3], [56, 8, 2]] as const) {
      context.beginPath();
      context.arc(x + dx, surface + dy + rock * Math.sin((x + dx) / 17 + scene.time / 95), radius, 0, Math.PI * 2);
      context.fill();
    }
    // Bubbles stirred up by the pour.
    const depth = bottom - surface - 24;
    if (!scene.still && depth > 0 && (scene.pourAge !== null || (scene.restAge !== null && scene.restAge < 600))) {
      context.fillStyle = '#FFE6B899';
      for (let bubble = 0; bubble < 9; bubble += 1) {
        const rise = (scene.time * (0.07 + (bubble % 3) * 0.025) + bubble * 53) % depth;
        context.beginPath();
        context.arc(x - 34 + ((bubble * 29) % 68) + Math.sin(scene.time / 130 + bubble) * 2, bottom - 12 - rise, 1.5 + (bubble % 3), 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  // The flutes and the shine of a cutting-chai glass.
  context.strokeStyle = '#1B120C40';
  context.lineWidth = 4;
  for (let flute = -2; flute <= 2; flute += 1) {
    const at = x + flute * narrow * 0.19;
    context.beginPath();
    context.moveTo(at, bottom - 18);
    context.lineTo(at + flute * 6, bottom - (bottom - top) * 0.5);
    context.stroke();
  }
  context.strokeStyle = '#FFFFFFB0';
  context.lineWidth = 9;
  context.beginPath();
  context.moveTo(x - wide / 2 + 17, top + 24);
  context.lineTo(x - narrow / 2 + 15, bottom - 32);
  context.stroke();
  context.restore();
}

function drawRim(context: CanvasRenderingContext2D): void {
  const { x, top, bottom, wide, narrow } = GLASS;
  context.strokeStyle = INK;
  context.lineWidth = 4.5;
  glassPath(context, x, top, bottom, wide, narrow, 14);
  context.stroke();
  context.lineWidth = 3.5;
  context.beginPath();
  context.ellipse(x, top, wide / 2, 9, 0, 0, Math.PI * 2);
  context.stroke();
}

function drawStream(context: CanvasRenderingContext2D, scene: Scene): void {
  const surface = yAt(Math.min(1, scene.level));
  const thick = scene.stream;
  const wobble = scene.still ? 0 : Math.sin(scene.time / 70) * 1.5;
  const points = [
    [SPOUT.x, SPOUT.y],
    [GLASS.x + 8 + wobble, SPOUT.y + 2],
    [GLASS.x, surface + 4],
  ] as const;
  // The head falls from the spout after the press; after the release the tail leaves the spout and follows it down.
  const head = scene.still || scene.pourAge === null ? 1 : easeOut(scene.pourAge / 130);
  const tail = scene.still || scene.restAge === null ? 0 : clamp(scene.restAge / DRIP_MS) ** 2;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  /** The point of the curve at `u` then `v`; equal values give a point on it, different ones the control of the piece between. */
  const at = (axis: 0 | 1, u: number, v: number) =>
    mix(mix(points[0][axis], points[1][axis], u), mix(points[1][axis], points[2][axis], u), v);
  for (const [color, wide] of [[INK, thick + 4], [CHAI, thick], [FROTH, thick / 3]] as const) {
    context.strokeStyle = color;
    context.lineWidth = wide;
    // The bright core is broken into pieces that run downwards, so the chai is seen to flow.
    if (color === FROTH && !scene.still) {
      context.setLineDash([14, 10]);
      context.lineDashOffset = -scene.time / 3;
    }
    context.beginPath();
    context.moveTo(at(0, tail, tail), at(1, tail, tail));
    context.quadraticCurveTo(at(0, tail, head), at(1, tail, head), at(0, head, head), at(1, head, head));
    context.stroke();
  }
  context.setLineDash([]);
  context.lineDashOffset = 0;
  if (head < 1) return;
  // Drops thrown up where it lands.
  context.fillStyle = FROTH;
  context.strokeStyle = INK;
  context.lineWidth = 2;
  for (let drop = 0; drop < 4; drop += 1) {
    const phase = scene.still ? 0.5 : (scene.time / 320 + drop / 4) % 1;
    const side = drop % 2 ? 1 : -1;
    context.beginPath();
    context.arc(GLASS.x + side * (12 + 24 * phase), surface - 70 * phase * (1 - phase), 5 * (1 - phase) + 1, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }
}

function drawSpill(context: CanvasRenderingContext2D): void {
  context.fillStyle = CHAI;
  context.strokeStyle = INK;
  context.lineWidth = 2.5;
  context.beginPath();
  context.ellipse(GLASS.x, GLASS.bottom + 2, 104, 9, 0, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  for (const side of [-1, 1]) {
    const x = GLASS.x + side * 70;
    context.beginPath();
    context.moveTo(x, GLASS.top - 4);
    context.quadraticCurveTo(x + side * 26, GLASS.top - 10, x + side * 18, GLASS.top + 34);
    context.quadraticCurveTo(x + side * 14, GLASS.top + 96, x + side * 6, GLASS.top + 90);
    context.quadraticCurveTo(x, GLASS.top + 62, x + side * 4, GLASS.top + 22);
    context.closePath();
    context.fill();
    context.stroke();
  }
}

/** Where to stop: a dashed line with a tag that points at the glass. */
function drawLine(context: CanvasRenderingContext2D, target: number): void {
  const y = yAt(target);
  for (const [color, wide] of [['#FFFFFF', 10], [GREEN, 5]] as const) {
    context.strokeStyle = color;
    context.lineWidth = wide;
    context.setLineDash([9, 12]);
    context.beginPath();
    context.moveTo(44, y);
    context.lineTo(226, y);
    context.stroke();
  }
  context.setLineDash([]);
  context.beginPath();
  context.moveTo(6, y - 11);
  context.lineTo(26, y - 11);
  context.lineTo(40, y);
  context.lineTo(26, y + 11);
  context.lineTo(6, y + 11);
  context.closePath();
  context.fillStyle = GREEN;
  context.fill();
  context.lineWidth = 2.5;
  context.strokeStyle = INK;
  context.stroke();
}

/** The word, the points and what to change next time, clear of the kettle and the glass. */
function drawResult(context: CanvasRenderingContext2D, scene: Scene, result: NonNullable<Scene['result']>): void {
  const grow = scene.still ? 1 : 0.4 + 0.6 * easeOutBack(result.age / 300);
  if (result.score >= 95) {
    for (let index = 0; index < 14; index += 1) {
      // Thrown up, then falling faster.
      const t = scene.still ? 0 : result.age / 1000;
      const fall = -90 * t + 220 * t * t;
      context.save();
      context.translate(20 + ((index * 89) % 320) + (scene.still ? 0 : Math.sin(result.age / 200 + index) * 6), 120 + ((index * 47) % 180) + fall);
      context.rotate(index * 1.3 + (scene.still ? 0 : result.age / 300));
      context.beginPath();
      context.ellipse(0, 0, 7, 3.6, 0, 0, Math.PI * 2);
      context.fillStyle = index % 3 ? ORANGE : GOLD;
      context.fill();
      context.lineWidth = 1.5;
      context.strokeStyle = INK;
      context.stroke();
      context.restore();
    }
  }
  context.save();
  context.translate(92, 141);
  context.rotate(-0.06);
  context.scale(grow, grow);
  const color = result.score >= 80 ? GOLD : result.spilled ? CORAL : '#FFFFFF';
  write(context, result.word, 0, -5, 36, color, { most: 160, outline: true });
  write(context, result.points, 0, 26, 22, '#FFFFFF', { most: 160, outline: true });
  write(context, result.tip, 0, 47, 14, INK, { most: 160 });
  context.restore();
}

/** The thumb button: ink on orange so it reads in sunlight. The whole canvas is the press target. */
function drawButton(context: CanvasRenderingContext2D, scene: Scene): void {
  const { x, y, radius } = BUTTON;
  const sunk = scene.pressed ? 5 : 0;
  const idle = scene.result !== null;
  // Your turn: rings leave the button while a cup waits to be poured.
  if (!idle && !scene.pressed && !scene.still) {
    const wave = (scene.time / 1100) % 1;
    context.beginPath();
    context.arc(x, y + 3, radius + 4 + 18 * wave, 0, Math.PI * 2);
    context.strokeStyle = `rgba(255, 211, 77, ${String(1 - wave)})`;
    context.lineWidth = 5;
    context.stroke();
  }
  context.beginPath();
  context.arc(x, y + 7, radius, 0, Math.PI * 2);
  context.fillStyle = INK;
  context.fill();
  context.beginPath();
  context.arc(x, y + sunk, radius, 0, Math.PI * 2);
  context.fillStyle = idle ? '#E8D6B4' : ORANGE;
  context.fill();
  context.lineWidth = 3.5;
  context.strokeStyle = INK;
  context.stroke();
  context.lineWidth = 5;
  context.strokeStyle = '#FFFFFF80';
  context.beginPath();
  context.arc(x, y + sunk, radius - 11, 3.6, 4.6);
  context.stroke();
  write(context, scene.button, x, y + sunk + 1, 24, idle ? '#8A775C' : INK, { most: 80 });
  write(context, scene.caption, x, 550, 14, CREAM, { most: 320 });
}
