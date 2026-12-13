import { Hono } from 'hono';
import { getCookie, deleteCookie } from 'hono/cookie';
import type { AppDeps, Env } from '../env';
import { requireAdmin, COOKIE_NAME, type AdminSession } from './auth.ts';
import { deleteSession } from './sessions.ts';
import { writeAudit } from './audit.ts';

export function adminRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.get('/auth/me', requireAdmin(deps), (c) => {
    const admin = c.get('admin');
    return c.json({ admin: { id: admin.id, email: admin.email } });
  });

  app.post('/auth/logout', requireAdmin(deps), async (c) => {
    const admin = c.get('admin');
    await deps.openDb(c.env)(async (db) => {
      const token = getCookie(c, COOKIE_NAME);
      if (token) {
        await deleteSession(db, token);
      }
      await writeAudit(db, admin.id, 'ADMIN_LOGOUT', { targetId: admin.id });
    });
    deleteCookie(c, COOKIE_NAME, { path: '/v1/admin', httpOnly: true, sameSite: 'Strict' });
    return c.json({ ok: true });
  });

  return app;
}
