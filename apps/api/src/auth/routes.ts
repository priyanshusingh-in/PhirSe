import { emailSchema, type AccountStatus } from '@phirse/shared';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { googleSubHmac, encrypt, parseKeyRing } from '../crypto';
import { players } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { randomToken } from '../http';
import { encodeBase64UrlJson } from '../providers/google';
import { createProviders, isMockMode } from '../providers';
import { loadPlatformStatus } from '../platform';
import { erasureDay } from '../privacy/purge';
import { endPlayerSession, findSession, startPlayerSession } from './session';
import {
  GOOGLE_COOKIE,
  GOOGLE_STATE_SECONDS,
  authorizationUrl,
  readPending,
  redirectUri,
  safeReturn,
  verifiedAccount,
} from './google';

const GOOGLE_PATH = '/v1/auth/google';
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/** Sign-in, sign-out and session status. Outside the Launch Gate, so existing players can always reach their account. */
export function authRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/google/start', (c) => {
    const state = randomToken();
    const nonce = randomToken();
    setCookie(c, GOOGLE_COOKIE, JSON.stringify({ state, nonce, returnPath: safeReturn(c.req.query('return')) }), {
      httpOnly: true,
      sameSite: 'Lax',
      path: GOOGLE_PATH,
      maxAge: GOOGLE_STATE_SECONDS,
      secure: !isMockMode(c.env),
    });
    if (isMockMode(c.env)) return c.redirect(`/v1/dev/google?state=${state}&nonce=${nonce}`);
    return c.redirect(authorizationUrl(c.env, state, nonce));
  });

  app.get('/google/callback', async (c) => {
    const pending = readPending(getCookie(c, GOOGLE_COOKIE));
    // The state cookie is single-use: cleared on every return, whatever happens next.
    deleteCookie(c, GOOGLE_COOKIE, { path: GOOGLE_PATH, secure: !isMockMode(c.env) });
    if (pending === null) return c.redirect('/?signin=failed');
    const failed = c.redirect(`${pending.returnPath}?signin=failed`);

    const code = c.req.query('code');
    if (code === undefined || c.req.query('state') !== pending.state) return failed;
    try {
      const claims = await createProviders(c.env).google.exchangeCode(code, redirectUri(c.env));
      const account = verifiedAccount(claims, { clientId: c.env.GOOGLE_CLIENT_ID, nonce: pending.nonce, now: new Date() });
      if (account === null) return failed;
      const sub = await googleSubHmac(c.env.PLAYER_HMAC_PEPPER, account.sub);
      const sealed = await encrypt(parseKeyRing(c.env.ENCRYPTION_KEYS), account.email);
      const signedIn = await deps.openDb(c.env)(async (db) => {
        const [existing] = await db.select({ id: players.id }).from(players).where(eq(players.googleSubHmac, sub)).limit(1);
        // While the platform is closed, only existing players come back (so they can delete their account).
        if (existing === undefined && !(await loadPlatformStatus(db)).isLive) return false;
        await db.transaction(async (tx) => {
          const [player] = await tx
            .insert(players)
            .values({ googleSubHmac: sub, emailEncryptedAes256: sealed.value, encryptionKeyVersion: sealed.keyVersion })
            .onConflictDoUpdate({
              target: players.googleSubHmac,
              set: { emailEncryptedAes256: sealed.value, encryptionKeyVersion: sealed.keyVersion },
            })
            .returning({ id: players.id });
          if (!player) throw new Error('player not created');
          await startPlayerSession(c, tx, player.id);
        });
        return true;
      });
      return signedIn ? c.redirect(pending.returnPath) : failed;
    } catch (error) {
      console.error('google sign-in failed', error instanceof Error ? error.name : 'unknown');
      return failed;
    }
  });

  app.get('/session', async (c) => {
    const status = await deps.openDb(c.env)(async (db): Promise<AccountStatus> => {
      const session = await findSession(c, db);
      if (session === null) return { state: 'SIGNED_OUT' };
      if (session.deleteRequestedAt === null) return { state: 'ACTIVE' };
      return { state: 'DELETION_PENDING', deletionDate: erasureDay(session.deleteRequestedAt) };
    });
    return c.json(status);
  });

  app.post('/logout', async (c) => {
    await deps.openDb(c.env)((db) => endPlayerSession(c, db));
    return c.json({ ok: true });
  });

  return app;
}

/** Mock mode only (404 otherwise): a form in place of Google's account picker. */
export function devRoutes() {
  const app = new Hono<{ Bindings: Env }>();
  const mockOnly = (env: Env) => {
    if (!isMockMode(env)) throw new AppError('NOT_FOUND', 'Route not found');
  };

  app.get('/google', (c) => {
    mockOnly(c.env);
    const state = c.req.query('state') ?? '';
    const nonce = c.req.query('nonce') ?? '';
    if (!TOKEN.test(state) || !TOKEN.test(nonce)) throw new AppError('VALIDATION_ERROR', 'Start sign-in again');
    return c.html(`<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Mock Google sign-in</title>
<form method="post" action="/v1/dev/google" style="font-family:sans-serif;max-width:24rem;margin:3rem auto">
<p>Development sign-in. Type any email address.</p>
<label>Email <input name="email" type="email" required></label>
<input type="hidden" name="state" value="${state}">
<input type="hidden" name="nonce" value="${nonce}">
<p><button type="submit">Continue</button></p>
</form></html>`);
  });

  app.post('/google', async (c) => {
    mockOnly(c.env);
    const form = await c.req.parseBody();
    const email = emailSchema.safeParse(form.email);
    const state = form.state;
    const nonce = form.nonce;
    if (!email.success || typeof state !== 'string' || typeof nonce !== 'string' || !TOKEN.test(state) || !TOKEN.test(nonce)) {
      throw new AppError('VALIDATION_ERROR', 'Check the email and try again');
    }
    // The mock's "code" is the ID token's claims, so the callback checks them like any other sign-in.
    const code = encodeBase64UrlJson({
      iss: 'https://accounts.google.com',
      aud: c.env.GOOGLE_CLIENT_ID,
      sub: `mock-${email.data}`,
      email: email.data,
      email_verified: true,
      nonce,
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    return c.redirect(`/v1/auth/google/callback?code=${code}&state=${state}`);
  });

  return app;
}
