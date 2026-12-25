import {
  CONSENT_VERSION,
  eraseConfirmRequestSchema,
  eraseRequestSchema,
  optOutRequestSchema,
  type PrivacyContact,
} from '@phirse/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { optOutPlayerId, phoneHmac } from '../crypto';
import type { Conn } from '../db/client';
import {
  consentAuditLogs,
  otpVerifications,
  platformConfig,
  playerSessions,
  players,
  tenantPlayers,
} from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { body, clientIp, limit, requestTrace } from '../http';
import { PHONE_LIMITS, checkOtp, sendOtp } from '../play/otp';
import { createProviders } from '../providers';

const IP_LIMIT = { limit: 10, windowSeconds: 900 };
const VERIFY_LIMIT = { limit: 30, windowSeconds: 900 };

type Trace = Awaited<ReturnType<typeof requestTrace>>;

/**
 * Right to erasure (spec 5.1). The row stays, so that counts and past vouchers still add up, but nothing in it leads
 * back to a person. The number is free to sign up again, as a new player. The consent log is append-only and keeps
 * its earlier rows.
 */
async function erase(db: Conn, hmac: string, trace: Trace): Promise<void> {
  const now = new Date();
  // The code rows stay, without the number and no longer usable: the daily breakers count them.
  await db
    .update(otpVerifications)
    .set({ phoneHmac: `erased:${crypto.randomUUID()}`, expiresAt: now })
    .where(eq(otpVerifications.phoneHmac, hmac));
  const [player] = await db
    .update(players)
    .set({
      phoneHmac: `erased:${crypto.randomUUID()}`,
      phoneEncryptedAes256: null,
      encryptionKeyVersion: null,
      globalOptOut: true,
      erasedAt: now,
    })
    .where(eq(players.phoneHmac, hmac))
    .returning({ id: players.id });
  // Nothing was held for this number.
  if (!player) return;
  await db.delete(playerSessions).where(eq(playerSessions.playerId, player.id));
  await db
    .update(tenantPlayers)
    .set({ consentCafeMarketing: false, consentNetworkMarketing: false })
    .where(eq(tenantPlayers.playerId, player.id));
  await db
    .insert(consentAuditLogs)
    .values({ playerId: player.id, action: 'ERASURE', scope: 'ALL', consentTextVersion: CONSENT_VERSION, ...trace });
}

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

  app.post('/opt-out', async (c) => {
    const { token } = await body(c, optOutRequestSchema);
    await limit(deps, c.env, `opt-out:ip:${clientIp(c)}`, [VERIFY_LIMIT]);
    const playerId = await optOutPlayerId(c.env.PHONE_HMAC_PEPPER, token);
    if (playerId === null) throw new AppError('LINK_INVALID', 'This link is not valid');
    const trace = await requestTrace(c, c.env.PHONE_HMAC_PEPPER);
    await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        const [changed] = await tx
          .update(players)
          .set({ globalOptOut: true })
          .where(and(eq(players.id, playerId), eq(players.globalOptOut, false), isNull(players.erasedAt)))
          .returning({ id: players.id });
        // A second tap changes nothing and logs nothing.
        if (!changed) return;
        await tx
          .insert(consentAuditLogs)
          .values({ playerId, action: 'OPT_OUT', scope: 'ALL', consentTextVersion: CONSENT_VERSION, ...trace });
      }),
    );
    return c.json({ ok: true });
  });

  // The same answer whether or not the number is known: only the phone's holder learns anything, at the next step.
  app.post('/erase/request', async (c) => {
    const input = await body(c, eraseRequestSchema);
    await limit(deps, c.env, `otp:ip:${clientIp(c)}`, [IP_LIMIT]);
    if (!(await createProviders(c.env).turnstile.verify(input.turnstileToken, clientIp(c)))) {
      throw new AppError('TURNSTILE_FAILED', 'We could not check your browser. Reload and try again.');
    }
    const hmac = await phoneHmac(c.env.PHONE_HMAC_PEPPER, input.phone);
    await limit(deps, c.env, `otp:phone:${hmac}`, PHONE_LIMITS);
    // No cafe: PhirSe pays for this code.
    await deps.openDb(c.env)((db) => sendOtp(db, c.env, null, input.phone, hmac));
    return c.json({ ok: true });
  });

  app.post('/erase/confirm', async (c) => {
    const input = await body(c, eraseConfirmRequestSchema);
    await limit(deps, c.env, `otp-verify:ip:${clientIp(c)}`, [VERIFY_LIMIT]);
    const hmac = await phoneHmac(c.env.PHONE_HMAC_PEPPER, input.phone);
    const trace = await requestTrace(c, c.env.PHONE_HMAC_PEPPER);
    await deps.openDb(c.env)(async (db) => {
      await checkOtp(db, c.env, null, hmac, input.code);
      await db.transaction((tx) => erase(tx, hmac, trace));
    });
    return c.json({ ok: true });
  });

  return app;
}
