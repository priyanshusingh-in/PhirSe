import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { routePath } from 'hono/route';
import { handlePaymentWebhook } from './billing';
import { objectKey } from './images';
import { campaignRoutes } from './campaigns/routes';
import { AppError } from './errors';
import type { AppDeps, Env } from './env';
import { loadPlatformStatus } from './platform';
import { loadPublicPrice } from './pricing';
import { devOutbox, isMockMode } from './providers';
import { adminRoutes } from './admin/routes.ts';
import { ownerRoutes } from './owner/routes.ts';
import { playRoutes } from './play/routes.ts';
import { privacyRoutes } from './privacy/routes.ts';
import { authRoutes, devRoutes } from './auth/routes.ts';
import type { AdminSession } from './admin/auth.ts';
import { resendWebhookRoutes } from './webhooks/resend';
import { originGuard } from './origin-guard';

export function createApp(deps: AppDeps): Hono<{ Bindings: Env; Variables: { admin: AdminSession } }> {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  // Cookies are sent with any cross-site form, so a state change must come from the app it belongs to, before anything else runs.
  app.use('/v1/*', originGuard);

  // Launch Gate (spec 8.1): operational routes stop while the platform is not live.
  // Always open: /health, /v1/platform/*, /v1/admin/*, /v1/privacy/*, /v1/auth/*, webhooks.
  app.use('/v1/play/*', async (c, next) => {
    const status = await deps.openDb(c.env)(loadPlatformStatus);
    if (!status.isLive) throw new AppError('PLATFORM_NOT_LIVE', 'PhirSe is launching soon');
    await next();
  });
  app.use('/v1/owner/*', async (c, next) => {
    const status = await deps.openDb(c.env)(loadPlatformStatus);
    if (!status.isLive) throw new AppError('PLATFORM_NOT_LIVE', 'The partner portal is launching soon');
    await next();
  });

  // Answers 503 when the database cannot be reached, so an outage shows up in the health check.
  app.get('/health', async (c) => {
    try {
      await deps.openDb(c.env)((db) => db.execute(sql`select 1`));
      return c.json({ ok: true });
    } catch {
      console.error('health check: database unreachable');
      return c.json({ ok: false }, 503);
    }
  });
  // Public, and never changed under one address: a new upload gets a new one.
  app.get('/v1/images/:id', async (c) => {
    const id = c.req.param('id');
    const object = /^[0-9a-f-]{36}$/.test(id) ? await c.env.IMAGES.get(objectKey(id)) : null;
    if (!object) throw new AppError('NOT_FOUND', 'Photo not found');
    return new Response(object.body, {
      headers: {
        'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  app.get('/v1/platform/status', async (c) => c.json(await deps.openDb(c.env)(loadPlatformStatus)));
  app.get('/v1/platform/price', async (c) => c.json(await deps.openDb(c.env)(loadPublicPrice)));

  // Only exists in mock mode; in any other mode it is a plain 404.
  app.get('/v1/dev/outbox', (c) => {
    if (!isMockMode(c.env)) throw new AppError('NOT_FOUND', 'Route not found');
    return c.json(devOutbox.list());
  });

  app.route('/v1/admin', adminRoutes(deps));
  app.route('/v1/owner', ownerRoutes(deps));
  app.route('/v1/owner', campaignRoutes(deps));
  app.route('/v1/play', playRoutes(deps));
  app.route('/v1/privacy', privacyRoutes(deps));
  app.route('/v1/auth', authRoutes(deps));
  app.route('/v1/dev', devRoutes());

  // Signed by Razorpay, not by a session. Outside the Launch Gate, so that a payment is never lost.
  app.post('/v1/webhooks/razorpay', async (c) => {
    const raw = await c.req.text();
    const signature = c.req.header('x-razorpay-signature') ?? '';
    try {
      await deps.openDb(c.env)((db) => handlePaymentWebhook(db, c.env, raw, signature));
    } catch (error) {
      if (error instanceof Error && error.message === 'bad webhook signature') console.warn('webhook signature rejected', 'razorpay');
      throw error;
    }
    return c.json({ ok: true });
  });

  // Signed by Svix. Outside the Launch Gate, so that a complaint is never lost while the platform is closed.
  app.route('/v1/webhooks', resendWebhookRoutes(deps));

  app.notFound((c) => c.json(new AppError('NOT_FOUND', 'Route not found').toBody(), 404));

  app.onError((err, c) => {
    if (err instanceof AppError) {
      if (err.retryAfterSeconds !== undefined) c.header('Retry-After', String(err.retryAfterSeconds));
      return c.json(err.toBody(), err.status);
    }
    // Method, route pattern, error name and stack frames only: messages, URLs and bodies can hold personal data or secrets.
    const frames = (err.stack ?? '').split('\n').filter((line) => line.trimStart().startsWith('at ')).join('\n');
    console.error('unhandled error', c.req.method, routePath(c), err.name, frames);
    return c.json(new AppError('INTERNAL_ERROR', 'Something went wrong').toBody(), 500);
  });

  return app;
}
