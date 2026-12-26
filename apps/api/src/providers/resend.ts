// Live email through Resend (POST /emails). Every failure is mapped to a SendError kind; see types.ts for what each means.
import type { Env } from '../env';
import { SendError, type EmailProvider, type SendErrorKind } from './types';

export const RESEND_URL = 'https://api.resend.com/emails';
export const DEFAULT_EMAIL_FROM = 'PhirSe <hello@send.bytefwd.tech>';
/** `send.bytefwd.tech` receives no mail, so replies go to the support inbox. */
const REPLY_TO = 'hello@bytefwd.tech';

/** A 429 whose error name says the account's quota is spent, not that requests come too fast. */
const QUOTA_NAMES = ['daily_quota_exceeded', 'monthly_quota_exceeded'];

async function errorName(response: Response): Promise<string> {
  try {
    const body: { name?: unknown } = await response.json();
    return typeof body.name === 'string' ? body.name : '';
  } catch {
    return '';
  }
}

/** The SendError for a response that is not 2xx. */
export async function failureOf(response: Response): Promise<SendError> {
  const { status } = response;
  let kind: SendErrorKind;
  if (status === 429) kind = QUOTA_NAMES.includes(await errorName(response)) ? 'quota' : 'rate_limited';
  else if (status === 401 || status === 403) kind = 'not_accepted';
  // 409: a request with this key is still running, so the first one may have gone out.
  else if (status === 408 || status === 409 || status >= 500) kind = 'unknown';
  else kind = 'refused';
  return new SendError(kind, `Resend answered ${String(status)}`);
}

export function liveEmail(env: Env): EmailProvider {
  return {
    async send(to, subject, text, options = {}) {
      if (!env.RESEND_API_KEY) throw new SendError('not_accepted', 'RESEND_API_KEY is missing');
      let response: Response;
      try {
        response = await fetch(RESEND_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${env.RESEND_API_KEY}`,
            'content-type': 'application/json',
            'idempotency-key': options.idempotencyKey ?? crypto.randomUUID(),
          },
          body: JSON.stringify({
            from: env.EMAIL_FROM || DEFAULT_EMAIL_FROM,
            reply_to: REPLY_TO,
            to: [to],
            subject,
            text,
            headers: options.headers,
          }),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        // A timeout or a dropped connection: the request may have reached Resend.
        throw new SendError('unknown', 'no answer from Resend');
      }
      if (!response.ok) throw await failureOf(response);
      const body: { id?: unknown } = await response.json();
      if (typeof body.id !== 'string') throw new SendError('unknown', 'Resend returned no message id');
      return body.id;
    },
  };
}
