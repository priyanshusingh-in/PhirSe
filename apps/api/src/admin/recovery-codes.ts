// Ten one-time recovery codes, shown once at enrolment. Base32 alphabet, no framework imports.

import { sha256Hex } from '../crypto';

const CODE_COUNT = 10;

function newRecoveryCode(): string {
  // `byte & 31` maps every random byte onto the 32-letter alphabet with equal probability.
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[byte & 31],
  ).join('');
  return `${letters.slice(0, 5)}-${letters.slice(5)}`;
}

/** Ten distinct codes in `XXXXX-XXXXX` form. */
export function newRecoveryCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < CODE_COUNT) codes.add(newRecoveryCode());
  return [...codes];
}

/** Uppercase and drop dashes and spaces, so a code can be typed in any of those forms. */
export function normaliseRecoveryCode(text: string): string {
  return text.toUpperCase().replace(/[-\s]/g, '');
}

/** `admins.recovery_code_hashes`: SHA-256 of the normalised code. */
export function hashRecoveryCode(text: string): Promise<string> {
  return sha256Hex(normaliseRecoveryCode(text));
}
