import { Hono } from 'hono';
import { AppError } from './errors';

export function createApp(): Hono {
  const app = new Hono();

  app.get('/health', (c) => c.json({ ok: true }));

  app.notFound((c) => c.json(new AppError('NOT_FOUND', 'Route not found').toBody(), 404));

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(err.toBody(), err.status);
    }
    console.error('unhandled error', err.name);
    return c.json(new AppError('INTERNAL_ERROR', 'Something went wrong').toBody(), 500);
  });

  return app;
}
