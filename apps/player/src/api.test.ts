import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadStatus } from './api';

const comingSoon = {
  player: { headline: 'Player headline', subtext: 'Player subtext' },
  partner: { headline: 'Partner headline', subtext: 'Partner subtext' },
  supportEmail: 'help@example.com',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(respond: () => Promise<Response>): void {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(respond));
}

function respondWith(response: Response): () => Promise<Response> {
  return () => Promise.resolve(response);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadStatus', () => {
  it('returns live when the platform is live', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ isLive: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadStatus()).resolves.toEqual({ kind: 'live' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('/v1/platform/status');
    expect(call?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns coming-soon with the player text only', async () => {
    stubFetch(respondWith(jsonResponse({ isLive: false, comingSoon })));

    await expect(loadStatus()).resolves.toEqual({
      kind: 'coming-soon',
      headline: 'Player headline',
      subtext: 'Player subtext',
      supportEmail: 'help@example.com',
    });
  });

  describe('when the status cannot be loaded', () => {
    async function expectUnavailable(respond: () => Promise<Response>): Promise<void> {
      stubFetch(respond);
      await expect(loadStatus()).resolves.toEqual({ kind: 'unavailable' });
    }

    it('returns unavailable on a network error', async () => {
      await expectUnavailable(() => Promise.reject(new TypeError('Failed to fetch')));
    });

    it('returns unavailable on a timeout', async () => {
      await expectUnavailable(() => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')));
    });

    it('returns unavailable on HTTP 503', async () => {
      await expectUnavailable(respondWith(jsonResponse({ code: 'PLATFORM_NOT_LIVE' }, 503)));
    });

    it('returns unavailable on HTTP 500', async () => {
      await expectUnavailable(respondWith(jsonResponse({ code: 'INTERNAL_ERROR' }, 500)));
    });

    it('returns unavailable when the body is not JSON', async () => {
      await expectUnavailable(respondWith(new Response('not json', { status: 200 })));
    });

    it('returns unavailable when the body fails the schema', async () => {
      await expectUnavailable(respondWith(jsonResponse({ isLive: false })));
    });

    it('returns unavailable when isLive has the wrong type', async () => {
      await expectUnavailable(respondWith(jsonResponse({ isLive: 'yes' })));
    });
  });
});
