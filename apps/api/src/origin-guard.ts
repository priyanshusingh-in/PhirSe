import type { MiddlewareHandler } from 'hono';
import type { Env } from './env';
import { AppError } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Signed or token-authenticated, not cookie-authenticated, so there is no browser origin to check. */
const NOT_COOKIE_AUTHENTICATED = [/^\/v1\/webhooks\//, /^\/v1\/privacy\/unsubscribe\/[^/]+$/];

const ADMIN_ROUTES = /^\/v1\/admin(\/|$)/;
const OWNER_ROUTES = /^\/v1\/owner(\/|$)/;

/** Super-Admin and partner routes belong to the dashboard (admin may have its own host); every other /v1 route to the player app. */
function appOrigin(env: Env, path: string): string {
  if (ADMIN_ROUTES.test(path)) return env.ADMIN_ORIGIN ?? env.DASHBOARD_ORIGIN;
  return OWNER_ROUTES.test(path) ? env.DASHBOARD_ORIGIN : env.PLAYER_ORIGIN;
}

/**
 * Refuses a state-changing request that a browser sends from another site. With an Origin header, it must be the origin the
 * route belongs to. Without one, a Sec-Fetch-Site other than same-origin is refused. A request with neither (a tool or a server) passes.
 */
export const originGuard: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const path = c.req.path;
  if (SAFE_METHODS.has(c.req.method) || NOT_COOKIE_AUTHENTICATED.some((rule) => rule.test(path))) return next();
  const origin = c.req.header('origin');
  if (origin === undefined) {
    const site = c.req.header('sec-fetch-site');
    if (site === undefined || site === 'same-origin') return next();
    throw new AppError('FORBIDDEN', 'This request must come from the PhirSe app');
  }
  if (origin !== appOrigin(c.env, path)) throw new AppError('FORBIDDEN', 'This request must come from the PhirSe app');
  return next();
};
