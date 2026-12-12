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

describe('admin area', () => {
  it('never calls fetch, even when the platform is not live', async () => {
    const fetchMock = stubFetch();

    renderAt('/admin');

    expect(await screen.findByRole('heading', { name: 'Super-Admin' })).toBeTruthy();
    expect(screen.getByText('Sign-in is not available yet.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('renders for every path under /admin', async () => {
    const fetchMock = stubFetch();

    renderAt('/admin/does-not-exist');

    expect(await screen.findByRole('heading', { name: 'Super-Admin' })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('has a sidebar and a top menu with the Overview link', () => {
    const fetchMock = stubFetch();

    renderAt('/admin');

    expect(screen.getByRole('navigation', { name: 'Super-Admin' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Super-Admin menu' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Overview' })).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
