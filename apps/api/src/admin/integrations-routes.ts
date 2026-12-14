import { integrationTestResultSchema, putSecretRequestSchema, sarvamSettingsPatchSchema } from '@phirse/shared';
import { Hono, type Context } from 'hono';
import { parseKeyRing } from '../crypto';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { writeAudit } from './audit.ts';
import { requireAdmin, type AdminSession } from './auth.ts';
import { testRazorpay, testSarvam } from './integration-tests.ts';
import { getSarvamSettings, listSecrets, putSecret, readSecret, updateSarvamSettings } from './integrations.ts';
import { limitIntegrationTest } from './limits.ts';

type AdminContext = Context<{ Bindings: Env; Variables: { admin: AdminSession } }>;

type BodySchema<T> = {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
};

/** Parse the JSON body; a body that is not JSON parses as `undefined` and fails validation. */
async function jsonBody<T>(c: AdminContext, schema: BodySchema<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json<unknown>();
  } catch {
    body = undefined;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Request body is invalid');
  return parsed.data;
}

/** Super-Admin integrations (API-10): write-only third-party secrets and the Sarvam settings. */
export function integrationsRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.get('/integrations/secrets', requireAdmin(deps), async (c) => {
    const secrets = await deps.openDb(c.env)(listSecrets);
    return c.json({ secrets });
  });

  app.put('/integrations/secrets', requireAdmin(deps), async (c) => {
    const body = await jsonBody(c, putSecretRequestSchema);
    const ring = parseKeyRing(c.env.ENCRYPTION_KEYS);
    const admin = c.get('admin');
    const item = await deps.openDb(c.env)((db) => putSecret(db, ring, admin.id, body.keyName, body.value));
    return c.json(item);
  });

  app.get('/integrations/sarvam', requireAdmin(deps), async (c) => {
    return c.json(await deps.openDb(c.env)(getSarvamSettings));
  });

  app.patch('/integrations/sarvam', requireAdmin(deps), async (c) => {
    const patch = await jsonBody(c, sarvamSettingsPatchSchema);
    const admin = c.get('admin');
    const settings = await deps.openDb(c.env)((db) => updateSarvamSettings(db, admin.id, patch));
    return c.json(settings);
  });

  app.post('/integrations/sarvam/test', requireAdmin(deps), async (c) => {
    const admin = c.get('admin');
    await limitIntegrationTest(deps, c.env, admin.id);
    const ring = parseKeyRing(c.env.ENCRYPTION_KEYS);
    const prepared = await deps.openDb(c.env)(async (db) => {
      const apiKey = await readSecret(db, ring, 'SARVAM_API_KEY');
      if (apiKey === null) throw new AppError('SECRET_NOT_CONFIGURED', 'Save the Sarvam API key before testing it');
      const settings = await getSarvamSettings(db);
      return { apiKey, model: settings.model };
    });
    const result = integrationTestResultSchema.parse(await testSarvam(prepared.apiKey, prepared.model));
    await deps.openDb(c.env)((db) => writeAudit(db, admin.id, 'INTEGRATION_TESTED', { targetId: 'sarvam', payload: result }));
    return c.json(result);
  });

  app.post('/integrations/razorpay/test', requireAdmin(deps), async (c) => {
    const admin = c.get('admin');
    await limitIntegrationTest(deps, c.env, admin.id);
    const ring = parseKeyRing(c.env.ENCRYPTION_KEYS);
    const prepared = await deps.openDb(c.env)(async (db) => {
      const keyId = await readSecret(db, ring, 'RAZORPAY_KEY_ID');
      if (keyId === null) throw new AppError('SECRET_NOT_CONFIGURED', 'Save the Razorpay key ID before testing it');
      const keySecret = await readSecret(db, ring, 'RAZORPAY_KEY_SECRET');
      if (keySecret === null) throw new AppError('SECRET_NOT_CONFIGURED', 'Save the Razorpay key secret before testing it');
      return { keyId, keySecret };
    });
    const result = integrationTestResultSchema.parse(await testRazorpay(prepared.keyId, prepared.keySecret));
    await deps.openDb(c.env)((db) => writeAudit(db, admin.id, 'INTEGRATION_TESTED', { targetId: 'razorpay', payload: result }));
    return c.json(result);
  });

  return app;
}
