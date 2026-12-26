import { optOutRequestSchema, type PrivacyContact } from '@phirse/shared';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { findSession, endPlayerSession } from '../auth/session';
import { optOutPlayerId } from '../crypto';
import { playerSessions, players, platformConfig } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { body, clientIp, limit, requestTrace } from '../http';
import { stopAllOffers } from './opt-out';

const VERIFY_LIMIT = { limit: 30, windowSeconds: 900 };

/** The privacy page (spec 5.1). Never behind the Launch Gate: these rights hold while the platform is closed. */
export function privacyRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/contact', async (c) => {
    const contact = await deps.openDb(c.env)(async (db): Promise<PrivacyContact> => {
      const [config] = await db.select().from(platformConfig).limit(1);
      const named = config && config.grievanceName !== '' && config.grievanceEmail !== '';
      return {
        supportEmail: config?.supportEmail ?? '',
        grievanceOfficer: named ? { name: config.grievanceName, email: config.grievanceEmail } : null,
      };
    });
    return c.json(contact);
  });

  /** Stops every offer to the player the token was made for. Repeating it changes nothing. */
  async function stopByToken(c: Context<{ Bindings: Env }>, token: string) {
    const playerId = await optOutPlayerId(c.env.PLAYER_HMAC_PEPPER, token);
    if (playerId === null) throw new AppError('LINK_INVALID', 'This link is not valid. Use the stop link in your newest offer email.');
    const trace = await requestTrace(c, c.env.PLAYER_HMAC_PEPPER);
    await deps.openDb(c.env)((db) => stopAllOffers(db, playerId, trace));
    return c.json({ ok: true });
  }

  app.post('/opt-out', async (c) => {
    const { token } = await body(c, optOutRequestSchema);
    await limit(deps, c.env, `opt-out:ip:${clientIp(c)}`, [VERIFY_LIMIT]);
    return stopByToken(c, token);
  });

  /**
   * The one-click stop in the List-Unsubscribe header (RFC 8058). Mail clients POST with no cookie and no body to read,
   * so the token in the path is all it needs.
   */
  app.post('/unsubscribe/:token', (c) => stopByToken(c, c.req.param('token')));

  /** Opening the link stops nothing: it sends the browser to the privacy page, which asks the player to confirm. */
  app.get('/unsubscribe/:token', (c) =>
    c.redirect(`${c.env.PLAYER_ORIGIN}/privacy#token=${encodeURIComponent(c.req.param('token'))}`),
  );

  /** Starts the 30-day wait. Every session ends, so the player signs in again to see the restore choice. */
  app.post('/delete', async (c) => {
    await deps.openDb(c.env)(async (db) => {
      const session = await findSession(c, db);
      if (session === null) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
      if (session.deleteRequestedAt !== null) throw new AppError('ACCOUNT_DELETION_PENDING', 'This account is already waiting to be deleted');
      await db.transaction(async (tx) => {
        await tx
          .update(players)
          .set({ deleteRequestedAt: new Date() })
          .where(and(eq(players.id, session.playerId), isNull(players.deleteRequestedAt)));
        await tx.delete(playerSessions).where(eq(playerSessions.playerId, session.playerId));
      });
      await endPlayerSession(c, db);
    });
    return c.json({ ok: true });
  });

  /** Cancels the wait. Consents stay as they were. Only a pending session can do this. */
  app.post('/restore', async (c) => {
    await deps.openDb(c.env)(async (db) => {
      const session = await findSession(c, db);
      if (session === null) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
      await db
        .update(players)
        .set({ deleteRequestedAt: null })
        .where(and(eq(players.id, session.playerId), isNotNull(players.deleteRequestedAt)));
    });
    return c.json({ ok: true });
  });

  return app;
}
