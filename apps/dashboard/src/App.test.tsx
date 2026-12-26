import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';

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

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function expectSingleScreen(kind: string) {
  const screens = document.querySelectorAll('[data-screen]');
  expect(screens).toHaveLength(1);
  expect(screens[0]?.getAttribute('data-screen')).toBe(kind);
  expect(document.querySelectorAll('main')).toHaveLength(1);
  expect(document.querySelectorAll('h1')).toHaveLength(1);
}

function deferred<T>() {
  let resolveValue: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    resolveValue = resolve;
  });
  return {
    promise,
    resolve: (value: T) => {
      resolveValue(value);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('admin host', () => {
  it('sends every non-admin address to Super-Admin', async () => {
    vi.stubGlobal('location', { hostname: 'admin-phirse.bytefwd.tech' });
    stubFetch().mockResolvedValue(jsonResponse({ code: 'UNAUTHENTICATED', message: 'Sign in to continue' }, 401));

    renderAt('/');

    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });
});

describe('partner area', () => {
  it('shows loading while the status request is in flight', () => {
    const fetchMock = stubFetch();
    fetchMock.mockReturnValue(new Promise<Response>(() => {}));

    renderAt('/');

    expect(screen.getByRole('heading', { name: 'Loading' })).toBeTruthy();
    expectSingleScreen('loading');
  });

  it('shows the coming-soon screen with the partner texts', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse(notLiveBody));

    renderAt('/');

    expect(
      await screen.findByRole('heading', { name: 'Partner portal launching soon' }),
    ).toBeTruthy();
    expect(screen.getByText('We are getting ready for cafes. Check back shortly.')).toBeTruthy();
    expect(document.querySelector('img[src="/art/chotu-welcome.webp"]')).toBeTruthy();
    expect(screen.queryByText('Player text')).toBeNull();
    expectSingleScreen('coming-soon');
  });

  it('shows the live screen when the platform is live', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ isLive: true }));
    fetchMock.mockResolvedValue(jsonResponse({ code: 'UNAUTHENTICATED', message: 'Sign in to continue' }, 401));

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Sign in to your cafe' })).toBeTruthy();
    expectSingleScreen('live');
  });

  it('shows the unavailable screen on a network error', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'We could not reach PhirSe' })).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expectSingleScreen('unavailable');
  });

  it('renders API text as text, never as markup', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(
      jsonResponse({
        ...notLiveBody,
        comingSoon: {
          ...notLiveBody.comingSoon,
          partner: {
            ...notLiveBody.comingSoon.partner,
            headline: '<img src=x onerror=alert(1)>',
          },
        },
      }),
    );

    renderAt('/');

    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
  });

  it('links to support with mailto and the API email', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse(notLiveBody));

    renderAt('/');

    const link = await screen.findByRole('link', { name: 'Write to support' });
    expect(link.getAttribute('href')).toBe('mailto:support@phirse.in');
  });

  it('retries the status request and disables the button while busy', async () => {
    const second = deferred<Response>();
    const fetchMock = stubFetch();
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockReturnValueOnce(second.promise);

    renderAt('/');
    await screen.findByRole('heading', { name: 'We could not reach PhirSe' });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    const retryButton = screen.getByRole('button');
    expect(retryButton instanceof HTMLButtonElement && retryButton.disabled).toBe(true);
    expect(retryButton.textContent).toBe('Trying again');

    await act(async () => {
      second.resolve(jsonResponse(notLiveBody));
      await Promise.resolve();
    });

    expect(
      await screen.findByRole('heading', { name: 'Partner portal launching soon' }),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows the partner area for any non-admin path', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse(notLiveBody));

    renderAt('/anything');

    expect(
      await screen.findByRole('heading', { name: 'Partner portal launching soon' }),
    ).toBeTruthy();
    expectSingleScreen('coming-soon');
  });
});

const adminMeBody = {
  admin: { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' },
};

const adminConfigBody = {
  isPlatformLive: false,
  playerComingSoonHeadline: 'Launching shortly',
  playerComingSoonSubtext: 'Come back soon to play.',
  partnerComingSoonHeadline: 'Partner portal launching soon',
  partnerComingSoonSubtext: 'We are getting ready for cafes.',
  supportEmail: 'support@phirse.in',
  grievanceName: '',
  grievanceEmail: '',
  updatedAt: '2026-12-13T00:00:00.000Z',
  updatedByAdminId: null,
};

const adminOverviewBody = {
  isPlatformLive: false,
  readiness: { pricingConfigured: false, secretsConfigured: [] as string[] },
  kpis: {
    activeTenants: 0,
    suspendedTenants: 0,
    players: 0,
    gameSessionsCompleted: 0,
    vouchersIssued: 0,
    vouchersRedeemed: 0,
  },
};

const adminGamesBody = {
  games: [
    {
      id: 'perfect-pour',
      name: 'Perfect Pour',
      description: '',
      isActive: true,
      defaultConfig: {},
      version: 1,
      createdAt: '2026-12-13T00:00:00.000Z',
    },
  ],
};

function errorResponse(code: string, status: number): Response {
  return new Response(JSON.stringify({ code, message: `${code} message` }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

type AdminHandler = (url: string, init: RequestInit | undefined) => Response | Promise<Response>;

/** Answer `/v1/admin/auth/me` with `me`, `/v1/platform/status` with `status` and the admin reads with `admin`; fail on anything else. */
function stubApi(
  me: () => Response | Promise<Response>,
  status: () => Response = () => jsonResponse(notLiveBody),
  admin: AdminHandler = (url) => {
    if (url.includes('/v1/admin/platform/config')) return jsonResponse(adminConfigBody);
    if (url.includes('/v1/admin/overview')) return jsonResponse(adminOverviewBody);
    if (url.includes('/v1/admin/games')) return jsonResponse(adminGamesBody);
    return Promise.reject(new Error(`unexpected request: ${url}`));
  },
) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    if (url.includes('/v1/admin/auth/me')) return Promise.resolve(me());
    if (url.includes('/v1/admin')) return Promise.resolve(admin(url, init));
    if (url.includes('/v1/platform/status')) return Promise.resolve(status());
    return Promise.reject(new Error(`unexpected request: ${url}`));
  });
  return fetchMock;
}

describe('admin area', () => {
  it('shows the Launch gate page when signed in and never calls /v1/platform/status', async () => {
    const fetchMock = stubApi(() => jsonResponse(adminMeBody));

    renderAt('/admin');

    expect(await screen.findByRole('heading', { name: 'Launch gate' })).toBeTruthy();
    await screen.findByText('Platform status');
    const urls = fetchMock.mock.calls.map((call) => urlOf(call[0]));
    expect(urls.some((url) => url.includes('/v1/admin/auth/me'))).toBe(true);
    expect(urls.some((url) => url.includes('/v1/admin/platform/config'))).toBe(true);
    expect(urls.some((url) => url.includes('/v1/admin/overview'))).toBe(true);
    expect(urls.some((url) => url.includes('/v1/platform/status'))).toBe(false);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
  });

  it('redirects to the sign-in screen when signed out without calling the admin reads', async () => {
    const fetchMock = stubApi(() => errorResponse('UNAUTHENTICATED', 401));

    renderAt('/admin');

    expect(
      await screen.findByRole('heading', { name: 'Sign in to Super-Admin' }),
    ).toBeTruthy();
    const urls = fetchMock.mock.calls.map((call) => urlOf(call[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/v1/admin/auth/me');
  });

  it('redirects /admin/does-not-exist to sign-in when signed out, and renders it when signed in', async () => {
    const signedOut = stubApi(() => errorResponse('UNAUTHENTICATED', 401));
    renderAt('/admin/does-not-exist');
    expect(
      await screen.findByRole('heading', { name: 'Sign in to Super-Admin' }),
    ).toBeTruthy();
    expect(signedOut.mock.calls.every((call) => urlOf(call[0]).includes('/v1/admin'))).toBe(true);

    vi.unstubAllGlobals();
    const signedIn = stubApi(() => jsonResponse(adminMeBody));
    renderAt('/admin/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Launch gate' })).toBeTruthy();
    await screen.findByText('Platform status');
    expect(signedIn.mock.calls.some((call) => urlOf(call[0]).includes('/v1/platform/status'))).toBe(
      false,
    );
  });

  it('has a sidebar and a top menu with the Launch gate link and a Sign out button', async () => {
    stubApi(() => jsonResponse(adminMeBody));

    renderAt('/admin');

    await screen.findByText('Platform status');
    expect(await screen.findByRole('navigation', { name: 'Super-Admin' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Super-Admin menu' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Launch gate' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Pricing' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'AI and integrations' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Game catalog' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Sign out' })).toHaveLength(2);
    expect(screen.getAllByText('admin@example.com').length).toBeGreaterThan(0);
  });

  it('shows a loading screen while /auth/me is in flight', () => {
    stubApi(() => new Promise<Response>(() => {}));

    renderAt('/admin');

    expectSingleScreen('loading');
  });

  it('the partner area never calls any /v1/admin route', async () => {
    const fetchMock = stubApi(() => errorResponse('UNAUTHENTICATED', 401));

    renderAt('/');

    expect(
      await screen.findByRole('heading', { name: 'Partner portal launching soon' }),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.every((call) => !urlOf(call[0]).includes('/v1/admin'))).toBe(true);
  });

  it('renders the game catalog when signed in and never calls /v1/platform/status', async () => {
    const fetchMock = stubApi(() => jsonResponse(adminMeBody));

    renderAt('/admin/games');

    expect(await screen.findByRole('heading', { name: 'Game catalog' })).toBeTruthy();
    expect(await screen.findByText('Perfect Pour')).toBeTruthy();
    expect(screen.getByText('perfect-pour')).toBeTruthy();
    expect(screen.getByText('Version 1')).toBeTruthy();
    const urls = fetchMock.mock.calls.map((call) => urlOf(call[0]));
    expect(urls.some((url) => url.includes('/v1/admin/auth/me'))).toBe(true);
    expect(urls.some((url) => url.includes('/v1/admin/games'))).toBe(true);
    expect(urls.some((url) => url.includes('/v1/platform/status'))).toBe(false);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    // One current link in the sidebar and one in the small-screen menu, both this tab.
    const current = [...document.querySelectorAll('[aria-current="page"]')].map((link) => link.textContent);
    expect(current).toEqual(['Game catalog', 'Game catalog']);
  });

  it('redirects to the sign-in screen when signed out and calls only /auth/me', async () => {
    const fetchMock = stubApi(() => errorResponse('UNAUTHENTICATED', 401));

    renderAt('/admin/games');

    expect(
      await screen.findByRole('heading', { name: 'Sign in to Super-Admin' }),
    ).toBeTruthy();
    const urls = fetchMock.mock.calls.map((call) => urlOf(call[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/v1/admin/auth/me');
  });
});

describe('public pages', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ['/about', 'About PhirSe'],
    ['/contact', 'Contact us'],
    ['/terms', 'Terms and conditions'],
    ['/refunds', 'Refunds and cancellation'],
    ['/privacy', 'Privacy for cafes'],
  ])('opens %s without asking the API anything', (path, title) => {
    const fetchMock = stubFetch();

    renderAt(path);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'About PhirSe' }).querySelectorAll('a')).toHaveLength(6);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ monthlyPaise: 49900 }, '₹499.00 a month for each cafe.'],
    [{ monthlyPaise: 0 }, 'The plan is free.'],
    [{ monthlyPaise: null }, 'The price is not set yet.'],
    [{ price: 'wrong shape' }, 'We could not load the price. Refresh the page to try again.'],
  ])('shows the price the API answers: %o', async (body, text) => {
    stubFetch().mockResolvedValue(jsonResponse(body));

    renderAt('/pricing');

    expect(await screen.findByText(text)).toBeTruthy();
  });
});
