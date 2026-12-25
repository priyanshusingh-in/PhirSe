import { Hono } from 'hono';
import { handlePaymentWebhook } from './billing';
import { objectKey } from './images';
import { campaignRoutes } from './campaigns/routes';
import { handleMetaWebhook } from './webhooks/meta';
import { AppError } from './errors';
import type { AppDeps, Env } from './env';
import { loadPlatformStatus } from './platform';
import { devOutbox, isMockMode } from './providers';
import { adminRoutes } from './admin/routes.ts';
import { ownerRoutes } from './owner/routes.ts';
import { playRoutes } from './play/routes.ts';
import { privacyRoutes } from './privacy/routes.ts';
import type { AdminSession } from './admin/auth.ts';

export function createApp(deps: AppDeps): Hono<{ Bindings: Env; Variables: { admin: AdminSession } }> {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  // Launch Gate (spec 8.1): operational routes stop while the platform is not live.
  // Always open: /health, /v1/platform/status, /v1/admin/*, /v1/privacy/*, webhooks.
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

  app.get('/health', (c) => c.json({ ok: true }));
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

  // Signed by Razorpay, not by a session. Outside the Launch Gate, so that a payment is never lost.
  app.post('/v1/webhooks/razorpay', async (c) => {
    const raw = await c.req.text();
    const signature = c.req.header('x-razorpay-signature') ?? '';
    await deps.openDb(c.env)((db) => handlePaymentWebhook(db, c.env, raw, signature));
    return c.json({ ok: true });
  });

  // Meta checks the address once with the string we gave it, then signs every event.
  app.get('/v1/webhooks/meta-whatsapp', (c) => {
    const expected = c.env.META_VERIFY_TOKEN;
    if (!expected || c.req.query('hub.verify_token') !== expected) {
      throw new AppError('SIGNATURE_INVALID', 'Signature check failed');
    }
    return c.text(c.req.query('hub.challenge') ?? '');
  });
  app.post('/v1/webhooks/meta-whatsapp', async (c) => {
    const raw = await c.req.text();
    const signature = c.req.header('x-hub-signature-256') ?? '';
    await deps.openDb(c.env)((db) => handleMetaWebhook(db, c.env, raw, signature));
    return c.json({ ok: true });
  });

  app.notFound((c) => c.json(new AppError('NOT_FOUND', 'Route not found').toBody(), 404));

  app.onError((err, c) => {
    if (err instanceof AppError) {
      if (err.retryAfterSeconds !== undefined) c.header('Retry-After', String(err.retryAfterSeconds));
      return c.json(err.toBody(), err.status);
    }
    console.error('unhandled error', err.name);
    return c.json(new AppError('INTERNAL_ERROR', 'Something went wrong').toBody(), 500);
  });

  return app;
}
