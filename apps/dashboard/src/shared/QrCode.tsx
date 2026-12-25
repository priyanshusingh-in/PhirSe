import { encode } from 'uqr';

interface QrCodeProps {
  value: string;
  label: string;
}

/**
 * QR code as an inline SVG built from React elements only (never the string-returning
 * `renderSVG`, never a raw-HTML prop). `uqr` with `border: 4` returns the quiet zone
 * inside `data`, so the matrix is drawn exactly as returned: `size` includes the
 * 4-module white ring on every side.
 */
export function QrCode({ value, label }: QrCodeProps) {
  const { size, data } = encode(value, { ecc: 'M', border: 4 });

  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y]?.[x] === true) {
        d += `M${String(x)} ${String(y)}h1v1h-1z`;
      }
    }
  }

  return (
    <svg
      aria-label={label}
      height={192}
      role="img"
      shapeRendering="crispEdges"
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      width={192}
    >
      <rect className="fill-surface" height={size} width={size} />
      <path className="fill-black" d={d} />
    </svg>
  );
}
