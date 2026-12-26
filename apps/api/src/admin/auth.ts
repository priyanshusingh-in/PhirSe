import { createMiddleware } from 'hono/factory';
import { getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import type { AppDeps, Env } from '../env';
import { isMockMode } from '../providers';
import { createSession, findSession, SESSION_ABSOLUTE_SECONDS } from './sessions.ts';
import type { Db } from '../db/client.ts';
import { AppError } from '../errors';

export const COOKIE_NAME = 'phirse_admin';

export interface AdminSession {
  id: string;
  email: string;
  sessionId: string;
}

/** Start a session and set the HttpOnly cookie. `secure` is off in mock mode so dev over http works. */
export async function startSession<E extends { Bindings: Env }>(c: Context<E>, db: Db, adminId: string): Promise<string> {
  const token = await createSession(db, adminId, new Date());
  setCookie(c, COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/v1/admin',
    maxAge: SESSION_ABSOLUTE_SECONDS,
    secure: !isMockMode(c.env),
  });
  return token;
}

/** Middleware: require a valid admin session. Stores `{ id, email, sessionId }` on `c.get('admin')`. */
export function requireAdmin(deps: AppDeps) {
  return createMiddleware<{ Bindings: Env; Variables: { admin: AdminSession } }>(async (c, next) => {
    const token = getCookie(c, COOKIE_NAME);
    if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');

    const session = await deps.openDb(c.env)((tx) => findSession(tx, token, new Date()));
    if (!session) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');

    c.set('admin', { id: session.admin.id, email: session.admin.email, sessionId: session.sessionId });
    await next();
  });
}
