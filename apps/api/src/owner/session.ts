import { and, eq, gt, lte } from 'drizzle-orm';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import type { Tenant } from '../cafe';
import { sha256Hex } from '../crypto';
import type { Db } from '../db/client';
import { ownerSessions, tenants } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { randomToken } from '../http';
import { isMockMode } from '../providers';

const COOKIE = 'phirse_owner';
const LIFETIME_SECONDS = 7 * 24 * 60 * 60;

export interface OwnerVars {
  Bindings: Env;
  Variables: { tenant: Tenant };
}

export async function startOwnerSession(c: Context<OwnerVars>, db: Db, tenantId: string): Promise<void> {
  const token = randomToken();
  const now = new Date();
  await db.delete(ownerSessions).where(lte(ownerSessions.expiresAt, now));
  await db.insert(ownerSessions).values({
    tenantId,
    tokenHash: await sha256Hex(token),
    expiresAt: new Date(now.getTime() + LIFETIME_SECONDS * 1000),
  });
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/v1/owner',
    maxAge: LIFETIME_SECONDS,
    secure: !isMockMode(c.env),
  });
}

export async function endOwnerSession(c: Context<OwnerVars>, db: Db): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await db.delete(ownerSessions).where(eq(ownerSessions.tokenHash, await sha256Hex(token)));
  deleteCookie(c, COOKIE, { path: '/v1/owner', httpOnly: true, sameSite: 'Strict' });
}

/** Require a signed-in owner. The tenant comes from the session only, never from the request. */
export function requireOwner(deps: AppDeps) {
  return createMiddleware<OwnerVars>(async (c, next) => {
    const token = getCookie(c, COOKIE);
    if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    const tokenHash = await sha256Hex(token);
    const rows = await deps.openDb(c.env)((db) =>
      db
        .select({ tenant: tenants })
        .from(ownerSessions)
        .innerJoin(tenants, eq(tenants.id, ownerSessions.tenantId))
        .where(and(eq(ownerSessions.tokenHash, tokenHash), gt(ownerSessions.expiresAt, new Date())))
        .limit(1),
    );
    const tenant = rows[0]?.tenant;
    if (!tenant) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    c.set('tenant', tenant);
    await next();
  });
}
