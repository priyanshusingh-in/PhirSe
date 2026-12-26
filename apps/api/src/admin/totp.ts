// TOTP (RFC 6238) with the settings every authenticator app supports: HMAC-SHA1, 6 digits, 30 s.
// Web Crypto only and no framework imports, so it runs in Workers and in Node tests.

import { safeEqual } from '../crypto.ts';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DIGITS = 6;
const STEP_SECONDS = 30;

/** RFC 4648 base32 without padding. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? '';
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? '';
  return out;
}

/** RFC 4648 base32 without padding. Lowercase letters are accepted; anything else throws. */
export function base32Decode(text: string): Uint8Array {
  const upper = text.toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of upper) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('base32 text has a character outside the alphabet');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(bytes);
}

/** 20 random bytes as 32 base32 characters. */
export function newTotpSecret(): string {
  return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

function stepFor(nowMs: number): number {
  return Math.floor(nowMs / 1000 / STEP_SECONDS);
}

async function codeForStep(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    base32Decode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const counter = new Uint8Array(8);
  let remaining = step;
  for (let i = 7; i >= 0; i--) {
    counter[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  // RFC 4226 section 5.3 dynamic truncation.
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    ((digest[offset + 1] ?? 0) << 16) |
    ((digest[offset + 2] ?? 0) << 8) |
    (digest[offset + 3] ?? 0);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** The 6-digit code for the 30-second step that contains `nowMs`. */
export async function totpCode(secret: string, nowMs: number): Promise<string> {
  return codeForStep(secret, stepFor(nowMs));
}

/** A matching step in the current step plus or minus one, or null. */
export async function matchTotpStep(secret: string, code: string, nowMs: number): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepFor(nowMs);
  for (const step of [current - 1, current, current + 1]) {
    if (safeEqual(await codeForStep(secret, step), code)) return step;
  }
  return null;
}

/** The string an authenticator app reads from a QR code or manual entry. */
export function otpauthUri(email: string, secret: string): string {
  return `otpauth://totp/PhirSe:${encodeURIComponent(email)}?secret=${secret}&issuer=PhirSe&algorithm=SHA1&digits=6&period=30`;
}
