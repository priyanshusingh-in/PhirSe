import { adminPlatformConfigPatchSchema, pricingInputSchema } from '@phirse/shared';
import { Hono, type Context } from 'hono';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { requireAdmin, type AdminSession } from './auth.ts';
import { addPricing, getOverview, getPlatformConfig, listPricing, updatePlatformConfig } from './platform-admin.ts';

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

/** Super-Admin platform endpoints (spec 9.3): Launch Gate switch, Coming Soon copy, pricing versions, overview. */
export function platformAdminRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.get('/platform/config', requireAdmin(deps), async (c) => {
    return c.json(await deps.openDb(c.env)(getPlatformConfig));
  });

  app.patch('/platform/config', requireAdmin(deps), async (c) => {
    const patch = await jsonBody(c, adminPlatformConfigPatchSchema);
    const admin = c.get('admin');
    const config = await deps.openDb(c.env)((db) => updatePlatformConfig(db, admin.id, patch));
    return c.json(config);
  });

  app.get('/pricing', requireAdmin(deps), async (c) => {
    const versions = await deps.openDb(c.env)(listPricing);
    return c.json({ versions });
  });

  app.post('/pricing', requireAdmin(deps), async (c) => {
    const input = await jsonBody(c, pricingInputSchema);
    const admin = c.get('admin');
    const version = await deps.openDb(c.env)((db) => addPricing(db, admin.id, input));
    return c.json(version, 201);
  });

  app.get('/overview', requireAdmin(deps), async (c) => {
    return c.json(await deps.openDb(c.env)(getOverview));
  });

  return app;
}
