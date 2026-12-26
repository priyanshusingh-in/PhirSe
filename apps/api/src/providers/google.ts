// Google sign-in over TLS: the code is traded at Google's token endpoint, and the ID token comes back on that same
// connection, so its claims are read without a signature check. The caller checks iss, aud, exp, nonce and email.
import type { Env } from '../env';
import type { GoogleProvider } from './types';

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export function encodeBase64UrlJson(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decodes a base64url JSON object, or throws. */
export function decodeBase64UrlJson(text: string): Record<string, unknown> {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not a JSON object');
  return parsed as Record<string, unknown>;
}

export function liveGoogle(env: Env): GoogleProvider {
  return {
    async exchangeCode(code, redirectUri) {
      const response = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`Google refused the code (${String(response.status)})`);
      const body: { id_token?: unknown } = await response.json();
      if (typeof body.id_token !== 'string') throw new Error('Google sent no ID token');
      const payload = body.id_token.split('.')[1];
      if (payload === undefined) throw new Error('malformed ID token');
      return decodeBase64UrlJson(payload);
    },
  };
}
