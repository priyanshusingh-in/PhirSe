import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };

const closedConfig = {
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

const liveConfig = { ...closedConfig, isPlatformLive: true };

const kpis = {
  activeTenants: 1,
  suspendedTenants: 2,
  players: 3,
  gameSessionsCompleted: 4,
  vouchersIssued: 5,
  vouchersRedeemed: 6,
  otpVerifiedLast30Days: 7,
};

const overviewClosedNoPricing = {
  isPlatformLive: false,
  readiness: { pricingConfigured: false, secretsConfigured: [] as string[] },
  kpis,
};

const overviewClosedPricing = {
  isPlatformLive: false,
  readiness: { pricingConfigured: true, secretsConfigured: ['SARVAM_API_KEY'] },
  kpis,
};

const overviewLive = { ...overviewClosedPricing, isPlatformLive: true };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function errorResponse(code: string, status: number): Response {
  return jsonResponse({ code, message: `${code} message` }, status);
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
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

interface Overrides {
  me?: () => Response | Promise<Response>;
  configGet?: () => Response | Promise<Response>;
  configPatch?: (body: Record<string, unknown>) => Response | Promise<Response>;
  overview?: () => Response | Promise<Response>;
}

/** Stub fetch; every request must be answered explicitly or the test fails. */
function stubApi(overrides: Overrides = {}) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/v1/admin/auth/me')) {
      return Promise.resolve(overrides.me ? overrides.me() : jsonResponse({ admin: ADMIN }));
    }
    if (url.includes('/v1/admin/platform/config') && method === 'PATCH') {
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      return Promise.resolve(
        overrides.configPatch ? overrides.configPatch(body) : jsonResponse(closedConfig),
      );
    }
    if (url.includes('/v1/admin/platform/config')) {
      return Promise.resolve(overrides.configGet ? overrides.configGet() : jsonResponse(closedConfig));
    }
    if (url.includes('/v1/admin/overview')) {
      return Promise.resolve(
        overrides.overview ? overrides.overview() : jsonResponse(overviewClosedNoPricing),
      );
    }
    return Promise.reject(new Error(`unexpected request: ${method} ${url}`));
  });
  return fetchMock;
}

function callsFor(fetchMock: ReturnType<typeof stubApi>, urlPart: string, method?: string) {
  return fetchMock.mock.calls.filter(
    (call) => urlOf(call[0]).includes(urlPart) && (method === undefined || (call[1]?.method ?? 'GET') === method),
  );
}

function bodyText(body: BodyInit | null | undefined): string {
  return typeof body === 'string' ? body : '';
}

function patchBodies(fetchMock: ReturnType<typeof stubApi>): Array<Record<string, unknown>> {
  return callsFor(fetchMock, '/v1/admin/platform/config', 'PATCH').map(
    (call) => JSON.parse(bodyText(call[1]?.body)) as Record<string, unknown>,
  );
}

function renderPage(path = '/admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

async function renderReady(overrides: Overrides = {}) {
  const fetchMock = stubApi(overrides);
  renderPage();
  await screen.findByRole('heading', { name: 'Launch gate' });
  await screen.findByText('Platform status');
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LaunchGate load states', () => {
  it('shows the h1 and Loading while both reads are pending, and calls each read once', async () => {
    const configGet = deferred<Response>();
    const overview = deferred<Response>();
    const fetchMock = stubApi({
      configGet: () => configGet.promise,
      overview: () => overview.promise,
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Launch gate' })).toBeTruthy();
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(document.querySelector('[data-screen="loading"]')).not.toBeNull();
    await vi.waitFor(() => {
      expect(callsFor(fetchMock, '/v1/admin/platform/config', 'GET')).toHaveLength(1);
    });
    expect(callsFor(fetchMock, '/v1/admin/overview', 'GET')).toHaveLength(1);
    expect(callsFor(fetchMock, '/v1/platform/status')).toHaveLength(0);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('shows the load-failure text, not a half page, when a response fails the contract', async () => {
    stubApi({ configGet: () => jsonResponse({ isPlatformLive: false }) });
    renderPage();

    expect(
      await screen.findByText('Could not reach PhirSe. Check your connection and try again.'),
    ).toBeTruthy();
    expect(screen.queryByText('Platform status')).toBeNull();
    expect(document.querySelector('[data-screen="failed"]')).not.toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('shows the failure text and Try again on a 500, and loads again on click', async () => {
    let overviewCalls = 0;
    const secondOverview = deferred<Response>();
    const fetchMock = stubApi({
      overview: () => {
        overviewCalls += 1;
        return overviewCalls === 1 ? errorResponse('INTERNAL_ERROR', 500) : secondOverview.promise;
      },
    });
    renderPage();

    const retry = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(retry);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Trying again' }).disabled).toBe(true);

    await act(async () => {
      secondOverview.resolve(jsonResponse(overviewClosedNoPricing));
      await Promise.resolve();
    });

    expect(await screen.findByText('Platform status')).toBeTruthy();
    expect(callsFor(fetchMock, '/v1/admin/platform/config', 'GET')).toHaveLength(2);
    expect(callsFor(fetchMock, '/v1/admin/overview', 'GET')).toHaveLength(2);
  });

  it('a 401 on a read ends the session: sign-in screen with the ended note', async () => {
    stubApi({ configGet: () => errorResponse('UNAUTHENTICATED', 401) });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    expect(screen.getByText('Your session ended. Sign in again.')).toBeTruthy();
  });
});

describe('LaunchGate ready states', () => {
  it('closed without pricing: tag, texts, disabled Go live, readiness and counts, filled fields', async () => {
    const fetchMock = await renderReady();

    expect(screen.getByText('Closed')).toBeTruthy();
    expect(
      screen.getByText('Closed. Players and cafe owners see the Coming Soon screens.'),
    ).toBeTruthy();
    const goLive = screen.getByRole<HTMLButtonElement>('button', { name: 'Go live' });
    expect(goLive.disabled).toBe(true);
    const hintLink = screen.getByRole('link', { name: 'Set pricing before going live.' });
    expect(hintLink.getAttribute('href')).toBe('/admin/pricing');
    expect(screen.getByText('Not set')).toBeTruthy();
    expect(screen.getByText('None yet')).toBeTruthy();
    for (const [label, value] of [
      ['Active cafes', '1'],
      ['Suspended cafes', '2'],
      ['Players', '3'],
      ['Games completed', '4'],
      ['Vouchers issued', '5'],
      ['Vouchers redeemed', '6'],
      ['OTP codes verified in the last 30 days', '7'],
    ] as const) {
      expect(screen.getByText(label)).toBeTruthy();
      expect(screen.getByText(value)).toBeTruthy();
    }
    expect(screen.getByLabelText<HTMLInputElement>('Player headline').value).toBe('Launching shortly');
    expect(screen.getByLabelText<HTMLInputElement>('Support email').value).toBe('support@phirse.in');
    expect(callsFor(fetchMock, '/v1/platform/status')).toHaveLength(0);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('closed with pricing and a saved secret: Go live enabled, Set, secret name shown', async () => {
    await renderReady({ overview: () => jsonResponse(overviewClosedPricing) });

    const goLive = screen.getByRole<HTMLButtonElement>('button', { name: 'Go live' });
    expect(goLive.disabled).toBe(false);
    expect(screen.queryByText('Set pricing before going live.')).toBeNull();
    expect(screen.getByText('Set')).toBeTruthy();
    expect(screen.getByText('SARVAM_API_KEY')).toBeTruthy();
  });

  it('live: tag, live text, Close platform button, no Go live button', async () => {
    await renderReady({
      configGet: () => jsonResponse(liveConfig),
      overview: () => jsonResponse(overviewLive),
    });

    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.getByText('Live. Players and cafe owners can use PhirSe.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close platform' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Go live' })).toBeNull();
  });

  it('renders server text as text, never as markup', async () => {
    await renderReady({
      configGet: () =>
        jsonResponse({
          ...closedConfig,
          playerComingSoonHeadline: '<img src=x onerror=alert(1)>',
          playerComingSoonSubtext: '<script>alert(1)</script>',
          supportEmail: '<img src=x onerror=alert(1)>',
        }),
      overview: () =>
        jsonResponse({
          ...overviewClosedPricing,
          readiness: { pricingConfigured: true, secretsConfigured: ['<b>x</b>'] },
        }),
    });

    expect(screen.getByLabelText<HTMLInputElement>('Player headline').value).toBe(
      '<img src=x onerror=alert(1)>',
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>('Player text').value).toBe(
      '<script>alert(1)</script>',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Support email').value).toBe(
      '<img src=x onerror=alert(1)>',
    );
    expect(screen.getByText('<b>x</b>')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('b')).toBeNull();
  });
});

describe('LaunchGate switch', () => {
  it('opens the dialog with focus on Cancel and sends no request until confirmed', async () => {
    const fetchMock = await renderReady({ overview: () => jsonResponse(overviewClosedPricing) });

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Go live?' })).toBeTruthy();
    expect(
      within(dialog).getByText('Players and cafe owners can use PhirSe as soon as you confirm.'),
    ).toBeTruthy();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(patchBodies(fetchMock)).toHaveLength(0);
  });

  it('Cancel, Escape and the scrim each close the dialog without a request and return focus', async () => {
    const fetchMock = await renderReady({ overview: () => jsonResponse(overviewClosedPricing) });
    const goLive = screen.getByRole<HTMLButtonElement>('button', { name: 'Go live' });
    goLive.focus();

    fireEvent.click(goLive);
    let dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement?.textContent).toBe('Go live');
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement?.textContent).toBe('Cancel');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(goLive);
    expect(patchBodies(fetchMock)).toHaveLength(0);

    fireEvent.click(goLive);
    dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(goLive);

    fireEvent.click(goLive);
    fireEvent.click(await screen.findByTestId('dialog-scrim'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(goLive);
    expect(patchBodies(fetchMock)).toHaveLength(0);
  });

  it('confirm sends exactly {"isPlatformLive":true}, shows the busy state, then the live page', async () => {
    let configCalls = 0;
    const patch = deferred<Response>();
    const fetchMock = await renderReady({
      overview: () => jsonResponse(overviewClosedPricing),
      configGet: () => {
        configCalls += 1;
        return jsonResponse(configCalls === 1 ? closedConfig : liveConfig);
      },
      configPatch: () => patch.promise,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Go live' });
    fireEvent.click(confirm);

    expect(within(dialog).getByRole('button', { name: 'Going live' })).toBeTruthy();
    expect(confirm.disabled).toBe(true);
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    fireEvent.click(confirm);
    expect(patchBodies(fetchMock)).toHaveLength(1);

    await act(async () => {
      patch.resolve(jsonResponse(liveConfig));
      await Promise.resolve();
    });

    expect(patchBodies(fetchMock)).toHaveLength(1);
    expect(patchBodies(fetchMock)[0]).toEqual({ isPlatformLive: true });
    expect(await screen.findByText('Live')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('The platform is live.');
    expect(screen.getByRole('button', { name: 'Close platform' })).toBeTruthy();
    expect(callsFor(fetchMock, '/v1/admin/platform/config', 'GET')).toHaveLength(2);
    expect(callsFor(fetchMock, '/v1/admin/overview', 'GET')).toHaveLength(2);
  });

  it('Close platform sends exactly {"isPlatformLive":false} with a danger confirm', async () => {
    let configCalls = 0;
    const fetchMock = await renderReady({
      configGet: () => {
        configCalls += 1;
        return jsonResponse(configCalls === 1 ? liveConfig : closedConfig);
      },
      overview: () => jsonResponse(configCalls === 1 ? overviewLive : overviewClosedPricing),
      configPatch: () => jsonResponse(closedConfig),
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close platform' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Close the platform?' })).toBeTruthy();
    expect(
      within(dialog).getByText(
        'Players and cafe owners see the Coming Soon screens as soon as you confirm. Super-Admin stays available.',
      ),
    ).toBeTruthy();
    const confirm = within(dialog).getByRole('button', { name: 'Close platform' });
    expect(confirm.className).toContain('bg-danger');
    fireEvent.click(confirm);

    expect(await screen.findByText('Closed')).toBeTruthy();
    expect(patchBodies(fetchMock)).toEqual([{ isPlatformLive: false }]);
    expect(screen.getByRole('status').textContent).toBe('The platform is closed.');
  });

  it.each([
    ['PRICING_NOT_CONFIGURED', () => errorResponse('PRICING_NOT_CONFIGURED', 409), 'Set pricing before going live.'],
    ['a 500', () => errorResponse('INTERNAL_ERROR', 500), 'Something went wrong. Try again.'],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'Could not reach PhirSe. Check your connection and try again.'],
    ['a proxy 502 with no error body', () => new Response('proxy error', { status: 502 }), 'Could not reach PhirSe. Check your connection and try again.'],
    ['a VALIDATION_ERROR', () => errorResponse('VALIDATION_ERROR', 400), 'Check the fields and try again.'],
  ])('a failed switch (%s) closes the dialog, shows its text and keeps the old state', async (_name, patch, message) => {
    await renderReady({
      overview: () => jsonResponse(overviewClosedPricing),
      configPatch: patch,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Go live' }));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', message);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Closed')).toBeTruthy();
    const goLive = screen.getByRole<HTMLButtonElement>('button', { name: 'Go live' });
    expect(goLive.disabled).toBe(false);
  });
});

describe('source scan', () => {
  it('no raw HTML, storage, console calls or arbitrary colours in non-test sources under src/', () => {
    const srcRoot = join(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) files.push(path);
      }
    };
    walk(srcRoot);
    expect(files.length).toBeGreaterThan(0);
    const banned = ['dangerouslySet' + 'InnerHTML', 'inner' + 'HTML', 'local' + 'Storage', 'session' + 'Storage', 'console.'];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const needle of banned) {
        expect(text.includes(needle), `${file} must not contain ${needle}`).toBe(false);
      }
      // A colour written into a class name, such as bg-[#123456].
      expect(/\[(#|rgb|hsl)/.test(text), `${file} must use theme colours`).toBe(false);
    }
  });
});
