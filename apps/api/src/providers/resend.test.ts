import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../env';
import { liveEmail } from './resend';
import { SendError } from './types';

const env = { RESEND_API_KEY: 're_test_key' } as unknown as Env;

afterEach(() => vi.unstubAllGlobals());

/** A fetch that answers every call with this status and JSON body. */
function answer(status: number, body: unknown = {}) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

/** The JSON body of the first request. */
function sentBody(fetchMock: ReturnType<typeof answer>): Record<string, unknown> {
  return JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>;
}

describe('Resend email provider', () => {
  it('posts the email with the key, the default sender, the idempotency key and the unsubscribe headers', async () => {
    const fetchMock = answer(200, { id: 'email_1' });
    vi.stubGlobal('fetch', fetchMock);
    const headers = {
      'List-Unsubscribe': '<https://api.test/v1/privacy/unsubscribe/p.abc>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };

    const id = await liveEmail(env).send('a@test.in', 'Offer', 'Hello', { idempotencyKey: 'recipient-1', headers });

    expect(id).toBe('email_1');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      authorization: 'Bearer re_test_key',
      'content-type': 'application/json',
      'idempotency-key': 'recipient-1',
    });
    expect(sentBody(fetchMock)).toEqual({
      from: 'PhirSe <hello@send.bytefwd.tech>',
      reply_to: 'hello@bytefwd.tech',
      to: ['a@test.in'],
      subject: 'Offer',
      text: 'Hello',
      headers,
    });
  });

  it('uses EMAIL_FROM when it is set', async () => {
    const fetchMock = answer(200, { id: 'email_2' });
    vi.stubGlobal('fetch', fetchMock);
    const custom = { RESEND_API_KEY: 're_test_key', EMAIL_FROM: 'Cafe <hi@bytefwd.tech>' } as unknown as Env;

    await liveEmail(custom).send('a@test.in', 's', 't');

    expect(sentBody(fetchMock).from).toBe('Cafe <hi@bytefwd.tech>');
  });

  it.each([
    [429, { name: 'rate_limit_exceeded' }, 'rate_limited'],
    [429, { name: 'daily_quota_exceeded' }, 'quota'],
    [429, { name: 'monthly_quota_exceeded' }, 'quota'],
    [401, { name: 'missing_api_key' }, 'not_accepted'],
    [403, { name: 'validation_error' }, 'not_accepted'],
    [422, { name: 'validation_error' }, 'refused'],
    [400, { name: 'invalid_idempotency_key' }, 'refused'],
    [408, {}, 'unknown'],
    [409, {}, 'unknown'],
    [500, {}, 'unknown'],
    [503, {}, 'unknown'],
  ] as const)('maps a %i answer %j to %s', async (status, body, kind) => {
    vi.stubGlobal('fetch', answer(status, body));

    const sent = liveEmail(env).send('a@test.in', 's', 't');

    await expect(sent).rejects.toBeInstanceOf(SendError);
    await expect(sent).rejects.toMatchObject({ kind });
  });

  it('treats a timeout or a dropped connection as unknown', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))));
    await expect(liveEmail(env).send('a@test.in', 's', 't')).rejects.toMatchObject({ kind: 'unknown' });
  });

  it('treats a 2xx answer with no message id as unknown', async () => {
    vi.stubGlobal('fetch', answer(200, {}));
    await expect(liveEmail(env).send('a@test.in', 's', 't')).rejects.toMatchObject({ kind: 'unknown' });
  });

  it('sends nothing and reports not accepted when the key is missing', async () => {
    const fetchMock = answer(200, { id: 'never' });
    vi.stubGlobal('fetch', fetchMock);

    await expect(liveEmail({} as Env).send('a@test.in', 's', 't')).rejects.toMatchObject({ kind: 'not_accepted' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
