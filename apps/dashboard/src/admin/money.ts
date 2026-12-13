/**
 * Integer-only money maths. Fields take rupees with up to two decimals; the API stores whole paise.
 * No floating-point maths here: the pattern is checked first against the whole trimmed string, the
 * fraction is padded to two digits and combined with integer multiplication.
 */

/** Convert a rupees string ("999", "999.5", "1.50") to paise, or null when the pattern does not match. */
export function rupeesToPaise(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [wholePart, fractionPart] = trimmed.split('.');
  const whole = Number(wholePart);
  const fraction = fractionPart === undefined ? 0 : Number(fractionPart.padEnd(2, '0'));
  return whole * 100 + fraction;
}

/** Convert a quota string ("500") to a whole number, or null when the pattern does not match or the value is not a safe integer. */
export function quotaFromText(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/** Format whole paise as rupees with exactly two decimals and Indian digit grouping ("₹12,34,567.89"). */
export function formatPaise(paise: number): string {
  const whole = Math.floor(paise / 100);
  const fraction = paise % 100;
  return `₹${new Intl.NumberFormat('en-IN').format(whole)}.${String(fraction).padStart(2, '0')}`;
}

/** Format whole paise as a plain input string ("99900" -> "999", "150" -> "1.5", "5" -> "0.05"). */
export function paiseToInput(paise: number): string {
  const whole = Math.floor(paise / 100);
  const fraction = paise % 100;
  if (fraction === 0) return String(whole);
  const digits = String(fraction).padStart(2, '0');
  return `${String(whole)}.${digits.replace(/0+$/, '')}`;
}
