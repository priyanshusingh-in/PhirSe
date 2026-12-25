import type { MiddlewareHandler } from 'hono';
import type { Env } from './env';
import { AppError } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Signed or token-authenticated, not cookie-authenticated, so there is no browser origin to check. */
const NOT_COOKIE_AUTHENTICATED = [/^\/v1\/webhooks\//, /^\/v1\/privacy\/unsubscribe\/[^/]+$/];

/** Partner and Super-Admin routes belong to the dashboard; every other /v1 route belongs to the player app. */
const DASHBOARD_ROUTES = /^\/v1\/(admin|owner)(\/|$)/;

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
  const expected = DASHBOARD_ROUTES.test(path) ? c.env.DASHBOARD_ORIGIN : c.env.PLAYER_ORIGIN;
  if (origin !== expected) throw new AppError('FORBIDDEN', 'This request must come from the PhirSe app');
  return next();
};
