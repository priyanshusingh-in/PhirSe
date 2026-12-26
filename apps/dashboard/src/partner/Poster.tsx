import { useEffect, useRef, useState } from 'react';
import { textOnAccent } from '@phirse/shared';
import { encode, renderSVG } from 'uqr';

import { cardClass, errorClass, hintClass, pageTitleClass, primaryButtonClass, secondaryButtonClass } from '../shared/ui';
import { PLAYER_ORIGIN, useOwner } from './api';

// A-series paper has one shape, so one drawing serves A3, A4 and A6. This is A3 at 150 dots per inch.
const WIDTH = 1754;
const HEIGHT = 2480;
const FONT = '"Plus Jakarta Sans", sans-serif';
const PAPERS = [
  { format: 'a4', label: 'A4 wall poster', mm: [210, 297] },
  { format: 'a3', label: 'A3 street standee', mm: [297, 420] },
  { format: 'a6', label: 'A6 table tent', mm: [105, 148] },
] as const;

function drawQr(context: CanvasRenderingContext2D, url: string, left: number, top: number, side: number): void {
  const { size, data } = encode(url, { ecc: 'M', border: 4 });
  const cell = Math.floor(side / size);
  const inset = Math.floor((side - cell * size) / 2);
  context.fillStyle = '#ffffff';
  context.fillRect(left, top, side, side);
  context.fillStyle = '#000000';
  data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) context.fillRect(left + inset + x * cell, top + inset + y * cell, cell, cell);
    });
  });
}

/** One centred line, made smaller until it fits the paper. */
function line(context: CanvasRenderingContext2D, text: string, y: number, size: number, weight = 700): void {
  let fitted = size;
  do {
    context.font = `${String(weight)} ${String(fitted)}px ${FONT}`;
    fitted -= 4;
  } while (context.measureText(text).width > WIDTH - 160 && fitted > 24);
  context.fillText(text, WIDTH / 2, y);
}

function drawPoster(canvas: HTMLCanvasElement, name: string, accent: string, url: string): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = accent;
  context.fillRect(0, 0, WIDTH, 560);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = textOnAccent(accent);
  line(context, name, 280, 150, 800);
  context.fillStyle = '#18181b';
  line(context, 'Play a game. Win a treat.', 760, 110);
  drawQr(context, url, (WIDTH - 1200) / 2, 900, 1200);
  context.fillStyle = '#18181b';
  line(context, 'Scan with your phone camera', 2220, 70);
  line(context, url.replace(/^https?:\/\//, ''), 2340, 56, 500);
}

function download(href: string, name: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
}

export function Poster() {
  const { cafe } = useOwner();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const url = `${PLAYER_ORIGIN}/${cafe.slug}`;

  useEffect(() => {
    const draw = () => {
      if (canvas.current) drawPoster(canvas.current, cafe.name, cafe.accent, url);
    };
    draw();
    // Draw again once the brand font is in; until then the canvas uses the fallback.
    if ('fonts' in document) void document.fonts.load(`700 100px ${FONT}`).then(draw);
  }, [cafe.name, cafe.accent, url]);

  function qrPng(): void {
    const square = document.createElement('canvas');
    square.width = 1200;
    square.height = 1200;
    const context = square.getContext('2d');
    if (!context) return;
    drawQr(context, url, 0, 0, 1200);
    download(square.toDataURL('image/png'), `${cafe.slug}-qr.png`);
  }

  function qrSvg(): void {
    const href = URL.createObjectURL(new Blob([renderSVG(url, { ecc: 'M', border: 4 })], { type: 'image/svg+xml' }));
    download(href, `${cafe.slug}-qr.svg`);
    URL.revokeObjectURL(href);
  }

  async function pdf(paper: (typeof PAPERS)[number]): Promise<void> {
    setError('');
    try {
      const { jsPDF } = await import('jspdf');
      const document_ = new jsPDF({ unit: 'mm', format: paper.format, compress: true });
      if (canvas.current) document_.addImage(canvas.current, 'JPEG', 0, 0, paper.mm[0], paper.mm[1]);
      document_.save(`${cafe.slug}-${paper.format}.pdf`);
    } catch {
      setError('The PDF could not be made. Check your connection and try again.');
    }
  }

  return (
    <div className="max-w-xl">
      <h1 className={pageTitleClass}>QR code and posters</h1>
      <p className={hintClass}>
        The code opens <span className="font-mono">{url}</span>. It never changes, so printed copies keep working.
      </p>
      <div className={`mt-4 ${cardClass}`}>
        <canvas aria-label="Poster preview" className="w-full max-w-xs border border-border" height={HEIGHT} ref={canvas} role="img" width={WIDTH} />
        <div className="mt-4 flex flex-wrap gap-2">
          {PAPERS.map((paper) => (
            <button className={primaryButtonClass} key={paper.format} onClick={() => void pdf(paper)} type="button">
              {paper.label} (PDF)
            </button>
          ))}
          <button className={secondaryButtonClass} onClick={qrPng} type="button">QR only (PNG)</button>
          <button className={secondaryButtonClass} onClick={qrSvg} type="button">QR only (SVG)</button>
        </div>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      </div>
    </div>
  );
}
