// Loaded on the first tap of "Share your win", so the drawing code stays out of the first download.
import type { ConsentLanguage } from '@phirse/shared';
import { el } from './dom';

const WIDTH = 1080;
const HEIGHT = 1920;
// Design tokens only (DESIGN.md): brand ground, surface text.
const GROUND = '#155E4B';
const TEXT = '#FFFFFF';
const FONT = '"Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
const FILE_NAME = 'phirse-win.png';
const ART_URL = '/art/chotu-celebrate.webp';

const COPY: Record<ConsentLanguage, { lead: string; footer: string; shareText: (cafe: string) => string }> = {
  en: {
    lead: 'I won at',
    footer: 'Play PhirSe at your cafe',
    shareText: (cafe) => `I won at ${cafe} on PhirSe`,
  },
  hi: {
    lead: 'मैंने जीता',
    footer: 'अपने कैफ़े में PhirSe खेलें',
    shareText: (cafe) => `मैंने ${cafe} पर PhirSe में जीता`,
  },
};

/** The words on the card and the share text. The only variable is the cafe name: no code, reward, QR or PIN. */
export function storyCopy(cafeName: string, language: ConsentLanguage): { lead: string; footer: string; shareText: string } {
  const copy = COPY[language];
  return { lead: copy.lead, footer: copy.footer, shareText: copy.shareText(cafeName) };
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

/** The mascot on a light disc: its dark lines would be lost on the green ground. A card without it is still worth sharing. */
async function drawMascot(context: CanvasRenderingContext2D): Promise<void> {
  const art = new Image();
  art.src = ART_URL;
  try {
    await art.decode();
  } catch {
    return;
  }
  context.fillStyle = TEXT;
  context.beginPath();
  context.arc(WIDTH / 2, 430, 250, 0, Math.PI * 2);
  context.fill();
  const scale = 400 / Math.max(art.naturalWidth, art.naturalHeight);
  const width = art.naturalWidth * scale;
  const height = art.naturalHeight * scale;
  context.drawImage(art, (WIDTH - width) / 2, 430 - height / 2, width, height);
}

/** The largest size, from 120 down, at which the cafe name fits in at most three lines. */
function fitName(context: CanvasRenderingContext2D, name: string): { size: number; lines: string[] } {
  let fitted = { size: 72, lines: [name] };
  for (const size of [120, 96, 72]) {
    context.font = `700 ${String(size)}px ${FONT}`;
    fitted = { size, lines: wrap(context, name, WIDTH - 160) };
    if (fitted.lines.length <= 3) break;
  }
  return fitted;
}

async function renderCard(cafeName: string, language: ConsentLanguage): Promise<Blob> {
  const copy = storyCopy(cafeName, language);
  await document.fonts.load(`700 120px ${FONT}`);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw the picture.');

  context.fillStyle = GROUND;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  await drawMascot(context);
  context.fillStyle = TEXT;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `700 48px ${FONT}`;
  context.fillText('PhirSe', WIDTH / 2, 120);
  context.font = `400 56px ${FONT}`;
  context.fillText(copy.lead, WIDTH / 2, 780);

  const name = fitName(context, cafeName);
  name.lines.forEach((line, index) => {
    context.fillText(line, WIDTH / 2, 920 + index * name.size * 1.2);
  });

  context.font = `400 48px ${FONT}`;
  context.fillText(copy.footer, WIDTH / 2, 1700);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The picture could not be made.'));
    }, 'image/png');
  });
}

/** Share the card as a picture; where files cannot be shared, save it instead. A cancelled share is not an error. */
export async function shareWin(cafeName: string, language: ConsentLanguage): Promise<void> {
  const blob = await renderCard(cafeName, language);
  const file = new File([blob], FILE_NAME, { type: 'image/png' });
  if ('canShare' in navigator && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: storyCopy(cafeName, language).shareText });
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
