// What the game looks like. No state of its own: every frame is drawn from a `Scene`.
// The level maps linearly to height (0 is the inside bottom, 1 the rim), so the line and the chai always agree.

export const WIDTH = 320;
export const HEIGHT = 400;

const INK = '#18181B';
const CLAY = '#C86D1F';
const CHAI = '#8F4A0E';
const EMPTY = '#FFFFFF';
const MUTED = '#8A877E';
const BRAND = '#155E4B';
const FONT = '"Plus Jakarta Sans", sans-serif';

const CENTRE = WIDTH / 2;
const RIM = 160;
const BOTTOM = 368;
const WALL = 10;
/** Half the inner width of the cup at a level: wider at the top. */
const halfWidth = (level: number): number => 58 + 32 * level;
const yAt = (level: number): number => BOTTOM - (BOTTOM - RIM) * level;

export interface Scene {
  level: number;
  target: number;
  accent: string;
  /** How far the kettle is tipped, 0 to 1. */
  tilt: number;
  /** Width of the stream in pixels, 0 when nothing flows. */
  stream: number;
  /** Milliseconds, for the moving surface and the steam. */
  time: number;
  rippling: boolean;
  steaming: boolean;
  /** Points of the finished cups, in order. */
  scores: readonly number[];
  /** The cup being played or just shown. */
  current: number;
  cupCount: number;
  result: { points: string; word: string } | null;
}

export function drawScene(context: CanvasRenderingContext2D, scene: Scene): void {
  context.clearRect(0, 0, WIDTH, HEIGHT);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  drawSlots(context, scene);
  drawCup(context, scene);
  if (scene.stream > 0) drawStream(context, scene);
  drawLine(context, scene);
  if (scene.level > 1) drawSpill(context, scene.level);
  drawKettle(context, scene.tilt);
  if (scene.result) drawResult(context, scene.result);
}

function drawSlots(context: CanvasRenderingContext2D, scene: Scene): void {
  const [wide, tall, gap] = [72, 36, 12];
  const start = CENTRE - (scene.cupCount * wide + (scene.cupCount - 1) * gap) / 2;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `700 18px ${FONT}`;
  for (let index = 0; index < scene.cupCount; index += 1) {
    const x = start + index * (wide + gap);
    const current = index === scene.current;
    context.beginPath();
    context.roundRect(x, 8, wide, tall, 6);
    context.fillStyle = EMPTY;
    context.fill();
    context.lineWidth = current ? 4 : 1.5;
    context.strokeStyle = current ? INK : MUTED;
    context.stroke();
    const score = scene.scores[index];
    if (score !== undefined) {
      context.fillStyle = INK;
      context.fillText(String(score), x + wide / 2, 8 + tall / 2 + 1);
    }
  }
}

/** The inside of the cup, from the bottom up to `level`. */
function insidePath(context: CanvasRenderingContext2D, level: number): void {
  context.beginPath();
  context.moveTo(CENTRE - halfWidth(0), BOTTOM);
  context.lineTo(CENTRE - halfWidth(level), yAt(level));
  context.lineTo(CENTRE + halfWidth(level), yAt(level));
  context.lineTo(CENTRE + halfWidth(0), BOTTOM);
  context.closePath();
}

function drawCup(context: CanvasRenderingContext2D, scene: Scene): void {
  context.beginPath();
  context.moveTo(CENTRE - halfWidth(1) - WALL, RIM);
  context.lineTo(CENTRE - halfWidth(0) - WALL, BOTTOM + 4);
  context.quadraticCurveTo(CENTRE - halfWidth(0), BOTTOM + 18, CENTRE - 40, BOTTOM + 18);
  context.lineTo(CENTRE + 40, BOTTOM + 18);
  context.quadraticCurveTo(CENTRE + halfWidth(0), BOTTOM + 18, CENTRE + halfWidth(0) + WALL, BOTTOM + 4);
  context.lineTo(CENTRE + halfWidth(1) + WALL, RIM);
  context.closePath();
  context.fillStyle = CLAY;
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = INK;
  context.stroke();

  insidePath(context, 1);
  context.fillStyle = EMPTY;
  context.fill();
  context.stroke();

  const level = Math.min(1, scene.level);
  if (level <= 0) return;
  context.save();
  insidePath(context, 1);
  context.clip();
  const surface = yAt(level);
  const wave = scene.rippling ? Math.sin(scene.time / 90) * 2.5 : 0;
  context.beginPath();
  context.moveTo(0, HEIGHT);
  context.lineTo(0, surface);
  context.bezierCurveTo(CENTRE - 40, surface - wave, CENTRE + 40, surface + wave, WIDTH, surface);
  context.lineTo(WIDTH, HEIGHT);
  context.closePath();
  context.fillStyle = CHAI;
  context.fill();
  context.restore();
  if (scene.steaming) drawSteam(context, surface, scene.time);
}

function drawSteam(context: CanvasRenderingContext2D, surface: number, time: number): void {
  context.save();
  // Never up into the kettle and the result.
  context.beginPath();
  context.rect(0, RIM - 14, WIDTH, HEIGHT);
  context.clip();
  context.strokeStyle = MUTED;
  context.lineWidth = 2.5;
  for (const [index, offset] of [-36, 34].entries()) {
    const x = CENTRE + offset;
    const y = surface - 10 - ((time / 60 + index * 9) % 14);
    context.beginPath();
    context.moveTo(x, y);
    context.bezierCurveTo(x - 8, y - 9, x + 8, y - 17, x, y - 26);
    context.stroke();
  }
  context.restore();
}

/** Where the kettle's spout ends at a tilt. */
function spout(tilt: number): [number, number] {
  const angle = 0.6 * tilt;
  const [x, y] = [56, -16];
  return [56 + x * Math.cos(angle) - y * Math.sin(angle), 94 + x * Math.sin(angle) + y * Math.cos(angle)];
}

function drawStream(context: CanvasRenderingContext2D, scene: Scene): void {
  const [x, y] = spout(scene.tilt);
  context.beginPath();
  context.moveTo(x, y);
  context.quadraticCurveTo(CENTRE, y, CENTRE, y + 36);
  context.lineTo(CENTRE, yAt(Math.min(1, scene.level)));
  context.strokeStyle = CHAI;
  context.lineWidth = scene.stream;
  context.stroke();
}

function drawKettle(context: CanvasRenderingContext2D, tilt: number): void {
  context.save();
  context.translate(56, 94);
  context.rotate(0.6 * tilt);
  context.lineWidth = 3;
  context.strokeStyle = INK;
  context.fillStyle = BRAND;
  // Handle.
  context.beginPath();
  context.arc(-4, -22, 24, Math.PI, 0);
  context.lineWidth = 6;
  context.stroke();
  context.lineWidth = 3;
  // Spout.
  context.beginPath();
  context.moveTo(22, 6);
  context.lineTo(56, -19);
  context.lineTo(56, -11);
  context.lineTo(28, 20);
  context.closePath();
  context.fill();
  context.stroke();
  // Body and lid.
  context.beginPath();
  context.moveTo(-32, -18);
  context.lineTo(24, -18);
  context.quadraticCurveTo(38, 30, 14, 30);
  context.lineTo(-22, 30);
  context.quadraticCurveTo(-46, 30, -32, -18);
  context.closePath();
  context.fill();
  context.stroke();
  context.beginPath();
  context.roundRect(-18, -27, 28, 9, 4);
  context.fillStyle = CLAY;
  context.fill();
  context.stroke();
  context.restore();
}

function drawLine(context: CanvasRenderingContext2D, scene: Scene): void {
  const y = yAt(scene.target);
  const half = halfWidth(scene.target) + 26;
  context.fillStyle = INK;
  context.fillRect(CENTRE - half - 3, y - 6, half * 2 + 6, 12);
  context.fillStyle = scene.accent;
  context.fillRect(CENTRE - half, y - 3, half * 2, 6);
}

function drawSpill(context: CanvasRenderingContext2D, level: number): void {
  const drop = Math.min(120, 20 + (level - 1) * 400);
  context.strokeStyle = CHAI;
  context.lineWidth = 9;
  for (const side of [-1, 1]) {
    const x = CENTRE + side * (halfWidth(1) + 4);
    context.beginPath();
    context.moveTo(x - side * 14, RIM);
    context.quadraticCurveTo(x + side * 6, RIM - 6, x + side * 6, RIM + 8);
    context.lineTo(x - side * 2, RIM + drop * (side < 0 ? 1 : 0.7));
    context.stroke();
  }
}

/** Beside the kettle, clear of the cup and the line. */
function drawResult(context: CanvasRenderingContext2D, result: { points: string; word: string }): void {
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = INK;
  context.font = `700 48px ${FONT}`;
  context.fillText(result.points, 232, 80);
  context.font = `700 22px ${FONT}`;
  context.fillText(result.word, 232, 120);
}
