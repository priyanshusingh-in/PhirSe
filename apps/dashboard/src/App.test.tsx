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
    expect(screen.getByText('Mascot goes here (AST-02)')).toBeTruthy();
    expect(screen.queryByText('Player text')).toBeNull();
    expectSingleScreen('coming-soon');
  });

  it('shows the live screen when the platform is live', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValue(jsonResponse({ isLive: true }));

    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Sign-in opens soon' })).toBeTruthy();
    expect(screen.getByText('Your cafe account will be available here shortly.')).toBeTruthy();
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
    expect(document.querySelector('img')).toBeNull();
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

/** Answer `/v1/admin/auth/me` with `me` and `/v1/platform/status` with `status`; fail on anything else. */
function stubApi(
  me: () => Response | Promise<Response>,
  status: () => Response = () => jsonResponse(notLiveBody),
) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input) => {
    const url = urlOf(input);
    if (url.includes('/v1/admin/auth/me')) return Promise.resolve(me());
    if (url.includes('/v1/platform/status')) return Promise.resolve(status());
    return Promise.reject(new Error(`unexpected request: ${url}`));
  });
  return fetchMock;
}

describe('admin area', () => {
  it('shows the shell when signed in and never calls /v1/platform/status', async () => {
    const fetchMock = stubApi(() => jsonResponse(adminMeBody));

    renderAt('/admin');

    expect(await screen.findByRole('heading', { name: 'Super-Admin' })).toBeTruthy();
    expect(screen.getByText('Signed in as admin@example.com.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf(fetchMock.mock.calls[0]?.[0] ?? '')).toContain('/v1/admin/auth/me');
    expect(
      fetchMock.mock.calls.some((call) => urlOf(call[0]).includes('/v1/platform/status')),
    ).toBe(false);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
  });

  it('redirects to the sign-in screen when signed out', async () => {
    stubApi(() => errorResponse('UNAUTHENTICATED', 401));

    renderAt('/admin');

    expect(
      await screen.findByRole('heading', { name: 'Sign in to Super-Admin' }),
    ).toBeTruthy();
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
    expect(await screen.findByRole('heading', { name: 'Super-Admin' })).toBeTruthy();
    expect(signedIn.mock.calls.some((call) => urlOf(call[0]).includes('/v1/platform/status'))).toBe(
      false,
    );
  });

  it('has a sidebar and a top menu with the Overview link and a Sign out button', async () => {
    stubApi(() => jsonResponse(adminMeBody));

    renderAt('/admin');

    expect(await screen.findByRole('navigation', { name: 'Super-Admin' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Super-Admin menu' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Overview' })).toHaveLength(2);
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
});
