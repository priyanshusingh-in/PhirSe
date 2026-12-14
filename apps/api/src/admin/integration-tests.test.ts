import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_FAILURE_REASONS } from '@phirse/shared';
import { testRazorpay, testSarvam } from './integration-tests.ts';

type FailureReason = (typeof TEST_FAILURE_REASONS)[number];

interface Call {
  url: string;
  init: RequestInit | undefined;
}

function firstCall(calls: Call[]): Call {
  const call = calls[0];
  if (!call) throw new Error('expected a fetch call');
  return call;
}

/** Replace the global fetch with a stub that records every call and answers with `response`. */
function stubResponse(response: Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(response);
  });
  return calls;
}

function bodyJson(call: Call): Record<string, unknown> {
  const body = call.init?.body;
  if (typeof body !== 'string') throw new Error('expected a JSON string body');
  return JSON.parse(body) as Record<string, unknown>;
}

function stubJson(status: number, body: unknown): Call[] {
  return stubResponse(new Response(JSON.stringify(body), { status }));
}

const SARVAM_KEY = 'test-sarvam-key-1234567890abcd';
const RAZORPAY_KEY_ID = 'rzp_test_FAKEFAKEFAKE1';
const RAZORPAY_SECRET = 'fake-razorpay-secret-123456';
const SARVAM_OK = { choices: [{ message: { content: 'ok' } }] };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('testSarvam', () => {
  it('makes one exact V2 chat call with only the subscription-key header', async () => {
    const calls = stubJson(200, SARVAM_OK);
    expect(await testSarvam(SARVAM_KEY, 'sarvam-105b')).toEqual({ ok: true });

    expect(calls).toHaveLength(1);
    const call = firstCall(calls);
    expect(call.url).toBe('https://api.sarvam.ai/v2/chat/completions');
    expect(call.init?.method).toBe('POST');
    const headers = new Headers(call.init?.headers);
    expect(headers.get('api-subscription-key')).toBe(SARVAM_KEY);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.get('content-type')).toBe('application/json');
    expect(call.init?.redirect).toBe('manual');
    expect(call.init?.signal).toBeInstanceOf(AbortSignal);

    const body = bodyJson(call) as {
      model: string;
      messages: unknown;
      max_tokens: number;
      reasoning_effort?: string;
    };
    expect(body.model).toBe('sarvam-105b');
    expect(body.messages).toEqual([{ role: 'user', content: 'Reply with the word ok.' }]);
    expect(body.max_tokens).toBe(16);
    expect(body.reasoning_effort).toBe('none');
  });

  it('omits reasoning_effort for sarvam-105b-conversations', async () => {
    const calls = stubJson(200, SARVAM_OK);
    expect(await testSarvam(SARVAM_KEY, 'sarvam-105b-conversations')).toEqual({ ok: true });
    const body = bodyJson(firstCall(calls));
    expect(body.model).toBe('sarvam-105b-conversations');
    expect('reasoning_effort' in body).toBe(false);
  });

  it('maps a refused key, a vendor limit and everything else to fixed reasons', async () => {
    const cases: [number, FailureReason | 'ok'][] = [
      [401, 'REJECTED_KEY'],
      [403, 'REJECTED_KEY'],
      [429, 'VENDOR_LIMIT'],
      [500, 'UNEXPECTED_RESPONSE'],
      [404, 'UNEXPECTED_RESPONSE'],
      [302, 'UNEXPECTED_RESPONSE'],
    ];
    for (const [status, reason] of cases) {
      stubJson(status, reason === 'REJECTED_KEY' ? { error: { code: 'invalid_api_key_error' } } : {});
      const result = await testSarvam(SARVAM_KEY, 'sarvam-105b');
      expect(result, String(status)).toEqual({ ok: false, reason });
    }
  });

  it('treats an empty, missing or malformed choices answer as unexpected', async () => {
    for (const body of [JSON.stringify({ choices: [] }), '{}', 'not json', '']) {
      stubResponse(new Response(body, { status: 200 }));
      expect(await testSarvam(SARVAM_KEY, 'sarvam-105b'), JSON.stringify(body)).toEqual({
        ok: false,
        reason: 'UNEXPECTED_RESPONSE',
      });
    }
  });

  it('maps a rejected fetch to UNREACHABLE', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
    expect(await testSarvam(SARVAM_KEY, 'sarvam-105b')).toEqual({ ok: false, reason: 'UNREACHABLE' });
  });

  it('maps a request that never answers to UNREACHABLE after the 8 second timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
        });
      });
    });
    const pending = testSarvam(SARVAM_KEY, 'sarvam-105b');
    await vi.advanceTimersByTimeAsync(8_000);
    await expect(pending).resolves.toEqual({ ok: false, reason: 'UNREACHABLE' });
  }, 15_000);
});

describe('testRazorpay', () => {
  it('makes one exact read-only orders call with Basic auth', async () => {
    const calls = stubJson(200, { entity: 'collection', count: 0, items: [] });
    expect(await testRazorpay(RAZORPAY_KEY_ID, RAZORPAY_SECRET)).toEqual({ ok: true });

    expect(calls).toHaveLength(1);
    const call = firstCall(calls);
    expect(call.url).toBe('https://api.razorpay.com/v1/orders?count=1');
    expect(call.init?.method).toBe('GET');
    expect(new Headers(call.init?.headers).get('authorization')).toBe(
      `Basic ${btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_SECRET}`)}`,
    );
    expect(call.init?.redirect).toBe('manual');
    expect(call.init?.signal).toBeInstanceOf(AbortSignal);
    expect(call.init?.body).toBeUndefined();
  });

  it('maps a refused key, a vendor limit and everything else to fixed reasons', async () => {
    const cases: [number, FailureReason][] = [
      [401, 'REJECTED_KEY'],
      [403, 'REJECTED_KEY'],
      [429, 'VENDOR_LIMIT'],
      [500, 'UNEXPECTED_RESPONSE'],
      [400, 'UNEXPECTED_RESPONSE'],
      [302, 'UNEXPECTED_RESPONSE'],
    ];
    for (const [status, reason] of cases) {
      stubJson(status, {});
      expect(await testRazorpay(RAZORPAY_KEY_ID, RAZORPAY_SECRET), String(status)).toEqual({ ok: false, reason });
    }
  });

  it('treats a malformed or non-object 200 answer as unexpected', async () => {
    for (const body of ['not json', '[]', '']) {
      stubResponse(new Response(body, { status: 200 }));
      expect(await testRazorpay(RAZORPAY_KEY_ID, RAZORPAY_SECRET), body).toEqual({
        ok: false,
        reason: 'UNEXPECTED_RESPONSE',
      });
    }
  });

  it('maps a rejected fetch to UNREACHABLE', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
    expect(await testRazorpay(RAZORPAY_KEY_ID, RAZORPAY_SECRET)).toEqual({ ok: false, reason: 'UNREACHABLE' });
  });

  it('answers UNEXPECTED_RESPONSE for a non-ASCII secret without calling fetch', async () => {
    const calls = stubJson(200, {});
    expect(await testRazorpay(RAZORPAY_KEY_ID, 'fake-razorpay-secret-€')).toEqual({
      ok: false,
      reason: 'UNEXPECTED_RESPONSE',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('vendor text', () => {
  it('never passes a vendor message back in the result', async () => {
    stubJson(403, { error: { message: 'SECRET-ECHO-12345' } });
    const result = await testSarvam(SARVAM_KEY, 'sarvam-105b');
    expect(JSON.stringify(result)).not.toContain('SECRET-ECHO');
    expect(JSON.stringify(result)).not.toContain('12345');
  });
});
