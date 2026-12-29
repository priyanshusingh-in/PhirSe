// Loaded on the first tap of "Share your win", so the drawing code stays out of the first download.
import { el } from './dom';

// Square: WhatsApp shows it whole, with the message and its link under it.
const SIZE = 1080;
// DESIGN.md colours, drawn like the PhirSe posters: green wave, cream ground, ink outlines, one pour of marigold.
const GREEN = '#155E4B';
const CREAM = '#F4EEE2';
const MARIGOLD = '#C86D1F';
const APRICOT = '#F0B469';
const INK = '#18181B';
const MUTED = '#5B5A55';
const WHITE = '#FFFFFF';
const FONT = '"Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
const FILE_NAME = 'phirse-win.png';
const ART_URL = '/art/chotu-celebrate.webp';

/** What a share says about the cafe: its name, its photo if it has one, and where to play there. */
export interface SharedCafe {
  name: string;
  imageUrl: string | null;
  link: string;
}

/** The words on the card and in the message: the cafe and its page only. No code, reward, QR or PIN. */
export function shareCopy(cafeName: string, link: string): { lead: string; shareText: string } {
  return { lead: 'I won at', shareText: `I won at ${cafeName} on PhirSe. Play here: ${link}` };
}

/** Greedy word wrap. A single word wider than the line stays whole. */
function wrap(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line === '' ? word : `${line} ${word}`;
    if (line !== '' && context.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

async function loadImage(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    return null;
  }
  return image;
}

function drawBand(context: CanvasRenderingContext2D): void {
  context.fillStyle = CREAM;
  context.fillRect(0, 0, SIZE, SIZE);
  context.fillStyle = GREEN;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(SIZE, 0);
  context.lineTo(SIZE, 370);
  context.bezierCurveTo(760, 330, 420, 480, 0, 420);
  context.fill();

  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.fillStyle = CREAM;
  context.font = `700 84px ${FONT}`;
  context.fillText('PhirSe', 64, 130);
  const width = context.measureText('PhirSe').width;
  context.fillStyle = APRICOT;
  context.font = `700 40px ${FONT}`;
  context.fillText('फिर से', 64 + width + 18, 130);
}

/** A tilted kettle top right, pouring into the picture: the pour is drawn first so the picture sits over its end. */
function drawPour(context: CanvasRenderingContext2D): void {
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = MARIGOLD;
  context.lineWidth = 24;
  context.beginPath();
  context.moveTo(812, 206);
  context.bezierCurveTo(750, 245, 800, 300, 680, 330);
  context.stroke();

  context.save();
  context.translate(925, 140);
  context.rotate(-0.55);
  context.strokeStyle = INK;
  context.fillStyle = CREAM;
  context.lineWidth = 16;
  context.beginPath();
  context.arc(52, -8, 50, -Math.PI / 2, Math.PI / 2);
  context.stroke();
  context.lineWidth = 8;
  // Spout, body, then the lid knob.
  context.beginPath();
  context.moveTo(-60, 20);
  context.quadraticCurveTo(-100, 20, -136, -18);
  context.lineTo(-112, -30);
  context.quadraticCurveTo(-92, -8, -60, -14);
  context.closePath();
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(-48, -52);
  context.lineTo(48, -52);
  context.lineTo(74, 52);
  context.lineTo(-74, 52);
  context.closePath();
  context.fill();
  context.stroke();
  context.beginPath();
  context.arc(0, -68, 15, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.restore();
}

/**
 * The cafe's photo filling a disc, with the mascot cheering beside it. With no photo the mascot takes the disc.
 * A card without either is still worth sharing.
 */
async function drawPicture(context: CanvasRenderingContext2D, imageUrl: string | null): Promise<void> {
  const photo = imageUrl === null ? null : await loadImage(imageUrl);
  const mascot = await loadImage(ART_URL);
  const art = photo ?? mascot;
  context.save();
  context.fillStyle = WHITE;
  context.beginPath();
  context.arc(SIZE / 2, 420, 210, 0, Math.PI * 2);
  context.fill();
  context.clip();
  if (art) {
    // A photo covers the disc; the mascot sits inside it.
    const scale = photo
      ? 420 / Math.min(art.naturalWidth, art.naturalHeight)
      : 350 / Math.max(art.naturalWidth, art.naturalHeight);
    const width = art.naturalWidth * scale;
    const height = art.naturalHeight * scale;
    context.drawImage(art, (SIZE - width) / 2, 420 - height / 2, width, height);
  }
  context.restore();
  context.strokeStyle = INK;
  context.lineWidth = 9;
  context.beginPath();
  context.arc(SIZE / 2, 420, 210, 0, Math.PI * 2);
  context.stroke();
  if (photo && mascot) {
    const scale = 270 / Math.max(mascot.naturalWidth, mascot.naturalHeight);
    context.drawImage(mascot, 660, 400, mascot.naturalWidth * scale, mascot.naturalHeight * scale);
  }
}

/** The largest size, from 96 down, at which the cafe name fits in at most two lines. */
function fitName(context: CanvasRenderingContext2D, name: string): { size: number; lines: string[] } {
  let fitted = { size: 60, lines: [name] };
  for (const size of [96, 76, 60]) {
    context.font = `700 ${String(size)}px ${FONT}`;
    fitted = { size, lines: wrap(context, name, SIZE - 160) };
    if (fitted.lines.length <= 2) break;
  }
  return fitted;
}

async function renderCard(cafe: SharedCafe): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`700 96px ${FONT}`),
    document.fonts.load(`700 40px ${FONT}`, 'फिर से'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw the picture.');

  drawBand(context);
  drawPour(context);
  await drawPicture(context, cafe.imageUrl);

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = MUTED;
  context.font = `400 46px ${FONT}`;
  context.fillText(shareCopy(cafe.name, cafe.link).lead, SIZE / 2, 700);

  // The name sits in the middle of its space, on one line or two.
  const name = fitName(context, cafe.name);
  const step = name.size * 1.15;
  context.fillStyle = INK;
  name.lines.forEach((line, index) => {
    context.fillText(line, SIZE / 2, 830 + (index - (name.lines.length - 1) / 2) * step, SIZE - 120);
  });
  context.fillStyle = GREEN;
  context.font = `700 42px ${FONT}`;
  context.fillText('Chai today. Back tomorrow.', SIZE / 2, 1012);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The picture could not be made.'));
    }, 'image/png');
  });
}

/** Share the card as a picture; where files cannot be shared, save it instead. A cancelled share is not an error. */
export async function shareWin(cafe: SharedCafe): Promise<void> {
  const blob = await renderCard(cafe);
  const file = new File([blob], FILE_NAME, { type: 'image/png' });
  if ('canShare' in navigator && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: shareCopy(cafe.name, cafe.link).shareText });
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      throw failure;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: FILE_NAME });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}
