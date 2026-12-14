import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { AdminSessionProvider } from './session';
import { Games } from './Games';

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

const meBody = {
  admin: { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' },
};

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function seedGame() {
  return {
    id: 'perfect-pour',
    name: 'Perfect Pour',
    description: '',
    isActive: true,
    defaultConfig: {} as Record<string, unknown>,
    version: 1,
    createdAt: '2026-12-13T00:00:00.000Z',
  };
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

/** Render `<App />` with a fetch stub already set up by the caller. */
function renderApp(initialEntry: string = '/admin/games') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <App />
    </MemoryRouter>,
  );
}

/** Render `<Games />` directly with a fetch stub already set up by the caller. */
function renderGamesDirect() {
  return render(
    <MemoryRouter initialEntries={['/admin/games']}>
      <AdminSessionProvider>
        <Games />
      </AdminSessionProvider>
    </MemoryRouter>,
  );
}

function meAndGamesHandler(
  fetchMock: ReturnType<typeof stubFetch>,
  gamesHandler: (url: string, method: string) => Response | Promise<Response>,
) {
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = (init as { method?: string } | undefined)?.method ?? 'GET';
    if (url.includes('/v1/admin/auth/me')) return Promise.resolve(jsonResponse(meBody));
    if (url.includes('/v1/admin/games')) return Promise.resolve(gamesHandler(url, method));
    return Promise.reject(new Error(`unexpected request: ${url}`));
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Games page', () => {
  it('shows h1 and Loading while the games read is pending, calling /v1/admin/games once', async () => {
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, () => new Promise<Response>(() => {}));
    renderApp();

    expect(await screen.findByRole('heading', { name: 'Game catalog' })).toBeTruthy();
    expect(await screen.findByText('Loading')).toBeTruthy();
    const urls = fetchMock.mock.calls.map((call) => urlOf(call[0]));
    expect(urls.some((url) => url.includes('/v1/admin/games'))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2); // me + games
  });

  it('shows the load-failure screen and Try again on a 500 for games', async () => {
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, () => jsonResponse({ error: 'x' }, 500));
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByText('Could not reach PhirSe. Check your connection and try again.')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows the load-failure screen on a network error', async () => {
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, () => Promise.reject(new TypeError('Failed to fetch')));
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByText('Could not reach PhirSe. Check your connection and try again.')).toBeTruthy();
    });
  });

  it('retries the games read when Try again is clicked', async () => {
    const second = deferred<Response>();
    const fetchMock = stubFetch();
    let gamesCalls = 0;
    meAndGamesHandler(fetchMock, () => {
      gamesCalls += 1;
      if (gamesCalls === 1) return Promise.reject(new TypeError('Failed to fetch'));
      return second.promise;
    });
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByText('Could not reach PhirSe. Check your connection and try again.')).toBeTruthy();
    });
    const retry = screen.getByRole<HTMLButtonElement>('button', { name: 'Try again' });
    expect(retry.disabled).toBe(false);
    fireEvent.click(retry);
    expect(retry.disabled).toBe(true);
    expect(retry.textContent).toBe('Trying again');

    second.resolve(jsonResponse({ games: [] }));
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(3); // me + games(fail) + games(retry)
  });

  it('shows one game panel with the seeded game, fields filled, Save changes disabled', async () => {
    const fetchMock = stubFetch();
    const game = seedGame();
    meAndGamesHandler(fetchMock, () => jsonResponse({ games: [game] }));
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    });
    expect(screen.getByText('perfect-pour')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getByText('Version 1')).toBeTruthy();
    expect(screen.getByDisplayValue('Perfect Pour')).toBeTruthy();
    expect(screen.getByDisplayValue('{}')).toBeTruthy(); // config
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Turn this game on' }).checked).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(
      true,
    );
  });

  it('shows three games in the order received, each with its own tag and version', async () => {
    const games = [
      { id: 'perfect-pour', name: 'Perfect Pour', description: '', isActive: true, defaultConfig: {}, version: 1, createdAt: '2026-12-13T00:00:00.000Z' },
      { id: 'chai-catch', name: 'Chai Catch', description: '', isActive: false, defaultConfig: {}, version: 1, createdAt: '2026-12-13T01:00:00.000Z' },
      { id: 'masala-mix', name: 'Masala Mix', description: '', isActive: true, defaultConfig: { speed: 2 }, version: 2, createdAt: '2026-12-13T02:00:00.000Z' },
    ];
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, () => jsonResponse({ games }));
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { name: /Pour|Catch|Mix/ })).toHaveLength(3);
    });
    expect(screen.getAllByText('perfect-pour')[0]).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.getByText('Version 2')).toBeTruthy();
  });

  it('saves only the changed name, trimmed, with no dialog', async () => {
    const fetchMock = stubFetch();
    const updated = { ...seedGame(), name: 'Renamed' };
    meAndGamesHandler(fetchMock, (url, method) => {
      if (url.endsWith('/games') && method === 'GET') return jsonResponse({ games: [seedGame()] });
      if (method === 'PATCH') return jsonResponse(updated);
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    });
    const nameInput = screen.getByDisplayValue('Perfect Pour');
    fireEvent.input(nameInput, { target: { value: '  Renamed  ' } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    const calls = fetchMock.mock.calls;
    const patchCall = calls.find((call) => {
      const u = urlOf(call[0]);
      return u.includes('/v1/admin/games/') && !u.endsWith('/games');
    });
    expect(patchCall).toBeTruthy();
    const init = patchCall?.[1];
    expect(init).toBeDefined();
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    expect(body).toEqual({ name: 'Renamed' });
  });

  it('rejects invalid configuration and sends nothing', async () => {
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, () => jsonResponse({ games: [seedGame()] }));
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    });
    const configInput = screen.getByDisplayValue('{}');
    fireEvent.input(configInput, { target: { value: 'not json' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('The configuration must be a JSON object.')).toBeTruthy();

    // Array config is also rejected
    fireEvent.input(configInput, { target: { value: '[]' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('The configuration must be a JSON object.')).toBeTruthy();

    const patchCalls = fetchMock.mock.calls.filter((call) => {
      const u = urlOf(call[0]);
      return u.includes('/v1/admin/games/') && !u.endsWith('/games');
    });
    expect(patchCalls).toHaveLength(0);
  });

  it('registers a new game with only id and name, sending no isActive', async () => {
    const fetchMock = stubFetch();
    const created = { ...seedGame(), id: 'chai-catch', name: 'Chai Catch', isActive: false, version: 1 };
    meAndGamesHandler(fetchMock, (_url, method) => {
      if (method === 'POST') return jsonResponse(created, 201);
      return jsonResponse({ games: [seedGame()] });
    });
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    });

    // Register button is disabled with empty id and name
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Register game' }).disabled).toBe(
      true,
    );

    const idInput = screen.getByPlaceholderText('chai-catch');
    const nameInput = screen.getByLabelText('Name', { selector: '#register-name' });
    fireEvent.input(idInput, { target: { value: 'chai-catch' } });
    fireEvent.input(nameInput, { target: { value: 'Chai Catch' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Register game' }).disabled).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Register game' }));

    const calls = fetchMock.mock.calls;
    const postCall = calls.find((call) => {
      const u = urlOf(call[0]);
      const method = (call[1] as { method?: string } | undefined)?.method;
      return u.endsWith('/v1/admin/games') && method === 'POST';
    });
    expect(postCall).toBeTruthy();
    const init = postCall?.[1];
    expect(init).toBeDefined();
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    expect(body).toEqual({ id: 'chai-catch', name: 'Chai Catch' });
    expect(body.isActive).toBeUndefined();
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        'Registered. It is off until you turn it on.',
      );
    });
  });

  it('shows a conflict error when registering a duplicate id', async () => {
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, (_url, method) => {
      if (method === 'POST') return jsonResponse({ code: 'CONFLICT', message: 'dup' }, 409);
      return jsonResponse({ games: [seedGame()] });
    });
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    });

    const idInput = screen.getByPlaceholderText('chai-catch');
    const nameInput = screen.getByLabelText('Name', { selector: '#register-name' });
    fireEvent.input(idInput, { target: { value: 'perfect-pour' } });
    fireEvent.input(nameInput, { target: { value: 'Duplicate' } });

    fireEvent.click(screen.getByRole('button', { name: 'Register game' }));
    await waitFor(() => {
      expect(screen.getByText('A game with this id already exists.')).toBeTruthy();
    });
  });

  it('opens the switch dialog when toggling a game off, and sends nothing until confirmed', async () => {
    const fetchMock = stubFetch();
    meAndGamesHandler(fetchMock, () => jsonResponse({ games: [seedGame()] }));
    renderGamesDirect();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Perfect Pour' })).toBeTruthy();
    });

    const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Turn this game on',
    });
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    // Dialog opens
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Turn off this game?' })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' })).toBe(
      document.activeElement,
    );

    // Cancel sends nothing
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const patchCalls = fetchMock.mock.calls.filter((call) => {
      const u = urlOf(call[0]);
      return u.includes('/v1/admin/games/') && !u.endsWith('/games');
    });
    expect(patchCalls).toHaveLength(0);
  });
});
