import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadPartnerStatus } from './status';

const notLiveBody = {
  isLive: false,
  comingSoon: {
    player: { headline: 'Player text', subtext: 'Player subtext' },
    partner: {
      headline: 'Partner portal launching soon',
      subtext: 'We are getting ready for cafes. Check back shortly.',
    },
    supportEmail: 'support@phirse.in',
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadPartnerStatus', () => {
  it('returns live for { isLive: true }', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ isLive: true }));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'live' });
  });

  it('returns coming-soon with the partner texts only', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse(notLiveBody));

    await expect(loadPartnerStatus()).resolves.toEqual({
      kind: 'coming-soon',
      headline: 'Partner portal launching soon',
      subtext: 'We are getting ready for cafes. Check back shortly.',
      supportEmail: 'support@phirse.in',
    });
  });

  it('asks the status endpoint with an abort signal', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ isLive: true }));

    await loadPartnerStatus();

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/v1/platform/status');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns unavailable on a network error', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('returns unavailable on a timeout', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('returns unavailable on HTTP 503', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ error: 'nope' }, 503));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('returns unavailable on HTTP 500', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ error: 'nope' }, 500));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('returns unavailable on invalid JSON', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(new Response('not json', { status: 200 }));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('returns unavailable when comingSoon is missing', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ isLive: false }));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });

  it('returns unavailable when isLive is not a boolean', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ isLive: 'yes' }));

    await expect(loadPartnerStatus()).resolves.toEqual({ kind: 'unavailable' });
  });
});
