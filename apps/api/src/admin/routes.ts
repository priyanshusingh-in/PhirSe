import {
  adminEnrolConfirmRequestSchema,
  adminEnrolStartRequestSchema,
  adminLoginRequestSchema,
} from '@phirse/shared';
import { eq, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import { decrypt, encrypt, packEncrypted, parseKeyRing, unpackEncrypted } from '../crypto';
import type { Db } from '../db/client';
import { admins } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { requireAdmin, COOKIE_NAME, startSession, type AdminSession } from './auth.ts';
import { writeAudit } from './audit.ts';
import { limitAdminAttempt } from './limits.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import { hashRecoveryCode, newRecoveryCodes } from './recovery-codes.ts';
import { deleteSession } from './sessions.ts';
import { matchTotpStep, newTotpSecret, otpauthUri } from './totp.ts';
import { platformAdminRoutes } from './platform-admin-routes.ts';
import { integrationsRoutes } from './integrations-routes.ts';
import { gamesRoutes } from './games-routes.ts';
import { citiesRoutes } from './cities-routes.ts';
import { oversightRoutes } from './oversight-routes.ts';

const INVALID_CREDENTIALS = 'Email, password or code is wrong';
const CONFLICT_MESSAGE = 'Authenticator is already set up';

type AdminRow = typeof admins.$inferSelect;
type AdminContext = Context<{ Bindings: Env; Variables: { admin: AdminSession } }>;
type BodySchema<T> = {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
};

async function jsonBody<T extends { email: string; password: string }>(
  c: AdminContext,
  schema: BodySchema<T>,
  deps: AppDeps,
): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json<unknown>();
  } catch {
    body = undefined;
  }
  const email = typeof body === 'object' && body !== null && 'email' in body && typeof body.email === 'string'
    ? body.email
    : '';
  await limitAdminAttempt(deps, c.env, email, c.req.header('CF-Connecting-IP') ?? 'unknown');
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Request body is invalid');
  return parsed.data;
}

function invalidCredentials(): AppError {
  return new AppError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
}

async function findAdmin(db: Db, email: string): Promise<AdminRow | undefined> {
  return db.query.admins.findFirst({ where: eq(admins.email, email.trim().toLowerCase()) });
}

async function checkCredentials(db: Db, pepper: string, email: string, password: string): Promise<AdminRow> {
  const admin = await findAdmin(db, email);
  if (!admin) {
    await hashPassword(db, pepper, password);
    throw invalidCredentials();
  }
  if (!(await verifyPassword(db, pepper, password, admin.passwordHash))) {
    await writeAudit(db, admin.id, 'ADMIN_LOGIN_FAILED', { targetId: admin.id, payload: { reason: 'password' } });
    throw invalidCredentials();
  }
  return admin;
}

async function failedCode(db: Db, admin: AdminRow): Promise<never> {
  await writeAudit(db, admin.id, 'ADMIN_LOGIN_FAILED', { targetId: admin.id, payload: { reason: 'code' } });
  throw invalidCredentials();
}

async function setTotpSecret(db: Db, adminId: string, packed: string): Promise<void> {
  await db.update(admins).set({ totpSecretEncrypted: packed }).where(eq(admins.id, adminId));
}

export function adminRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.route('/', platformAdminRoutes(deps));
  app.route('/', integrationsRoutes(deps));
  app.route('/', gamesRoutes(deps));
  app.route('/', citiesRoutes(deps));
  app.route('/', oversightRoutes(deps));

  app.get('/auth/me', requireAdmin(deps), (c) => {
    const admin = c.get('admin');
    return c.json({ admin: { id: admin.id, email: admin.email } });
  });

  app.post('/auth/enrol/start', async (c) => {
    const body = await jsonBody(c, adminEnrolStartRequestSchema, deps);
    const ring = parseKeyRing(c.env.ENCRYPTION_KEYS);
    const result = await deps.openDb(c.env)(async (db) => {
      const admin = await checkCredentials(db, c.env.PASSWORD_PEPPER, body.email, body.password);
      if (admin.totpEnabledAt !== null) throw new AppError('CONFLICT', CONFLICT_MESSAGE);
      const secret = newTotpSecret();
      await setTotpSecret(db, admin.id, packEncrypted(await encrypt(ring, secret)));
      return { secret, otpauthUri: otpauthUri(admin.email, secret) };
    });
    return c.json(result);
  });

  app.post('/auth/enrol/confirm', async (c) => {
    const body = await jsonBody(c, adminEnrolConfirmRequestSchema, deps);
    const ring = parseKeyRing(c.env.ENCRYPTION_KEYS);
    const result = await deps.openDb(c.env)(async (db) => {
      const admin = await checkCredentials(db, c.env.PASSWORD_PEPPER, body.email, body.password);
      if (admin.totpEnabledAt !== null || admin.totpSecretEncrypted === null) {
        throw new AppError('CONFLICT', 'Authenticator enrolment is not available');
      }
      const secret = await decrypt(ring, unpackEncrypted(admin.totpSecretEncrypted));
      const step = await matchTotpStep(secret, body.code, Date.now());
      if (step === null) return failedCode(db, admin);

      const recoveryCodes = newRecoveryCodes();
      const hashes = await Promise.all(recoveryCodes.map(hashRecoveryCode));
      const updated = await db.execute(sql`
        update admins
        set totp_enabled_at = now(), totp_last_step = ${step}, recovery_code_hashes = ${sql.param(hashes)}::text[]
        where id = ${admin.id} and totp_enabled_at is null
        returning id
      `);
      if (updated.rows.length === 0) throw new AppError('CONFLICT', 'Authenticator enrolment is not available');

      await startSession(c, db, admin.id);
      await writeAudit(db, admin.id, 'ADMIN_TOTP_ENROLLED', { targetId: admin.id });
      return { admin: { id: admin.id, email: admin.email }, recoveryCodes };
    });
    return c.json(result);
  });

  app.post('/auth/login', async (c) => {
    const body = await jsonBody(c, adminLoginRequestSchema, deps);
    const ring = parseKeyRing(c.env.ENCRYPTION_KEYS);
    const result = await deps.openDb(c.env)(async (db) => {
      const admin = await checkCredentials(db, c.env.PASSWORD_PEPPER, body.email, body.password);
      if (admin.totpEnabledAt === null) throw new AppError('TOTP_ENROLMENT_REQUIRED', 'Set up an authenticator before signing in');
      if (body.code === undefined) throw new AppError('TOTP_REQUIRED', 'Enter your authenticator code');

      if (/^\d{6}$/.test(body.code)) {
        if (admin.totpSecretEncrypted === null) return failedCode(db, admin);
        const secret = await decrypt(ring, unpackEncrypted(admin.totpSecretEncrypted));
        const step = await matchTotpStep(secret, body.code, Date.now());
        if (step === null) return failedCode(db, admin);
        const updated = await db.execute(sql`
          update admins set totp_last_step = ${step}
          where id = ${admin.id} and (totp_last_step is null or totp_last_step < ${step})
          returning id
        `);
        if (updated.rows.length === 0) return failedCode(db, admin);
      } else {
        const hash = await hashRecoveryCode(body.code);
        const used = await db.execute(sql`
          update admins set recovery_code_hashes = array_remove(recovery_code_hashes, ${hash})
          where id = ${admin.id} and ${hash} = any(recovery_code_hashes)
          returning id
        `);
        if (used.rows.length === 0) return failedCode(db, admin);
        await writeAudit(db, admin.id, 'ADMIN_RECOVERY_CODE_USED', { targetId: admin.id });
      }

      await startSession(c, db, admin.id);
      await writeAudit(db, admin.id, 'ADMIN_LOGIN', { targetId: admin.id });
      return { admin: { id: admin.id, email: admin.email } };
    });
    return c.json(result);
  });

  app.post('/auth/logout', requireAdmin(deps), async (c) => {
    const admin = c.get('admin');
    await deps.openDb(c.env)(async (db) => {
      const token = getCookie(c, COOKIE_NAME);
      if (token) await deleteSession(db, token);
      await writeAudit(db, admin.id, 'ADMIN_LOGOUT', { targetId: admin.id });
    });
    deleteCookie(c, COOKIE_NAME, { path: '/v1/admin', httpOnly: true, sameSite: 'Strict' });
    return c.json({ ok: true });
  });

  return app;
}
