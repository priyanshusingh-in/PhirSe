// Google sign-in (OpenID Connect, code flow). The browser is sent to Google and back; the state and nonce live in a
// short-lived cookie. Only the claims are checked here: no signature, because the ID token arrives over TLS from Google.
import { slugSchema } from '@phirse/shared';
import type { Env } from '../env';

export const GOOGLE_COOKIE = 'phirse_google';
export const GOOGLE_STATE_SECONDS = 10 * 60;
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

/** `/`, `/privacy`, or a cafe's address. Anything else becomes `/`. Used when sign-in starts and when it is read back. */
export function safeReturn(path: unknown): string {
  if (typeof path !== 'string' || !path.startsWith('/')) return '/';
  if (path === '/' || path === '/privacy') return path;
  return slugSchema.safeParse(path.slice(1)).success ? path : '/';
}

export const redirectUri = (env: Env) => `${env.PLAYER_ORIGIN}/v1/auth/google/callback`;

export function authorizationUrl(env: Env, state: string, nonce: string): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(env),
    response_type: 'code',
    scope: 'openid email',
    state,
    nonce,
  }).toString();
  return url.toString();
}

export interface GoogleAccount {
  sub: string;
  email: string;
}

/** The account the claims name, or null when any check fails. Never says which check failed to the browser. */
export function verifiedAccount(
  claims: Record<string, unknown>,
  expected: { clientId: string; nonce: string; now: Date },
): GoogleAccount | null {
  const { iss, aud, exp, nonce, email_verified: verified, sub, email } = claims;
  if (typeof iss !== 'string' || !ISSUERS.has(iss)) return null;
  if (aud !== expected.clientId) return null;
  if (typeof exp !== 'number' || exp * 1000 <= expected.now.getTime()) return null;
  if (nonce !== expected.nonce) return null;
  if (verified !== true) return null;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 255) return null;
  if (typeof email !== 'string' || email.length === 0 || email.length > 254) return null;
  return { sub, email: email.toLowerCase() };
}

export interface PendingSignIn {
  state: string;
  nonce: string;
  returnPath: string;
}

/** What the start step left in the cookie, or null when it is missing or was changed. */
export function readPending(raw: string | undefined): PendingSignIn | null {
  if (raw === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { state, nonce, returnPath } = parsed as Record<string, unknown>;
  if (typeof state !== 'string' || typeof nonce !== 'string') return null;
  return { state, nonce, returnPath: safeReturn(returnPath) };
}
