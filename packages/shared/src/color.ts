/** WCAG relative luminance of `#RRGGBB`. */
function luminance(hex: string): number {
  const channel = (at: number): number => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio of two `#RRGGBB` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Text colour for a cafe's accent fill: white or black, whichever reads better (DESIGN.md). */
export function textOnAccent(accent: string): '#FFFFFF' | '#000000' {
  return contrastRatio(accent, '#FFFFFF') >= contrastRatio(accent, '#000000') ? '#FFFFFF' : '#000000';
}
