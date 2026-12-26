// Resend's complaint and permanent-bounce events stop that customer's offers. Signed by Svix; no payload is stored.
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { safeEqual } from '../crypto';
import type { Db } from '../db/client';
import { campaignRecipients } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { stopAllOffers } from '../privacy/opt-out';

/** Svix's default tolerance between its timestamp and ours. */
const TOLERANCE_SECONDS = 5 * 60;
/** Resend events are a few hundred bytes. */
const MAX_BODY_BYTES = 64 * 1024;

const reject = () => new AppError('UNAUTHENTICATED', 'The webhook signature is not valid');

/** The svix-* headers that sign a webhook. */
export interface SvixHeaders {
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
}

/** The HMAC key: the base64 part of a `whsec_` secret. Throws when the secret is malformed. */
function signingKey(secret: string): Uint8Array {
  if (!secret.startsWith('whsec_')) throw reject();
  return Uint8Array.from(atob(secret.slice('whsec_'.length)), (char) => char.charCodeAt(0));
}

/** True when one `v1,` signature in the header is HMAC-SHA256(`id.timestamp.body`) with the secret. */
async function signatureMatches(secret: string, { id, timestamp, signature }: SvixHeaders, raw: string): Promise<boolean> {
  if (id === undefined || timestamp === undefined || signature === undefined) return false;
  const sent = Number(timestamp);
  if (!Number.isFinite(sent) || Math.abs(Date.now() / 1000 - sent) > TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey('raw', signingKey(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${raw}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return signature.split(' ').some((entry) => {
    const [version, value] = entry.split(',');
    return version === 'v1' && value !== undefined && safeEqual(value, expected);
  });
}

/** The event fields this handler reads. Everything else in the payload is dropped. */
interface ResendEvent {
  type?: unknown;
  data?: { email_id?: unknown; bounce?: { type?: unknown } };
}

/**
 * The send id of a complaint or a permanent bounce, or null for any other event. Throws unless the signature is valid.
 * Nothing about the payload is kept.
 */
export async function actionableSendId(env: Env, headers: SvixHeaders, raw: string): Promise<string | null> {
  const secret = env.RESEND_WEBHOOK_SECRET;
  // A missing or malformed secret rejects every webhook; the answer is the same as for a bad signature.
  const signed = secret !== undefined && (await signatureMatches(secret, headers, raw).catch(() => false));
  if (!signed) throw reject();
  let event: ResendEvent;
  try {
    event = JSON.parse(raw) as ResendEvent;
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Webhook body is not JSON');
  }
  const complained = event.type === 'email.complained';
  const bounced = event.type === 'email.bounced' && event.data?.bounce?.type === 'Permanent';
  const sendId = event.data?.email_id;
  return (complained || bounced) && typeof sendId === 'string' ? sendId : null;
}

/**
 * Stop the offers of the customer that a send belongs to. The send's id was saved on the recipient, so that is how
 * it is found. An unknown id changes nothing, and so does a repeat.
 */
export async function stopOffersForSend(db: Db, sendId: string): Promise<void> {
  const [recipient] = await db
    .select({ playerId: campaignRecipients.playerId })
    .from(campaignRecipients)
    .where(eq(campaignRecipients.providerMessageId, sendId));
  if (recipient) await stopAllOffers(db, recipient.playerId, {});
}

/** `POST /v1/webhooks/resend`. Outside the Launch Gate, like the payment webhook. */
export function resendWebhookRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env }>();
  // Counts the bytes as they arrive, so the size never depends on a declared length.
  const cap = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: () => {
      throw new AppError('VALIDATION_ERROR', 'Webhook body is too large');
    },
  });

  app.post('/resend', cap, async (c) => {
    const raw = await c.req.text();
    const headers: SvixHeaders = {
      id: c.req.header('svix-id'),
      timestamp: c.req.header('svix-timestamp'),
      signature: c.req.header('svix-signature'),
    };
    let sendId: string | null;
    try {
      sendId = await actionableSendId(c.env, headers, raw);
    } catch (error) {
      if (error instanceof AppError && error.code === 'UNAUTHENTICATED') console.warn('webhook signature rejected', 'resend');
      throw error;
    }
    if (sendId !== null) await deps.openDb(c.env)((db) => stopOffersForSend(db, sendId));
    return c.json({ ok: true });
  });

  return app;
}
