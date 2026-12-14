import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { AdminApiError } from './api';
import { adminErrorText } from './errors';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };
const SECRET_ORDER = [
  'SARVAM_API_KEY',
  'META_WABA_TOKEN',
  'META_APP_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
] as const;
type SecretName = (typeof SECRET_ORDER)[number];
interface SecretItem {
  keyName: SecretName;
  configured: boolean;
  maskedHint: string | null;
  updatedAt: string | null;
}
const UPDATED = '2026-12-14T00:00:00.000Z';

function secretsBody(saved: Partial<Record<SecretName, string>> = {}): { secrets: SecretItem[] } {
  return {
    secrets: SECRET_ORDER.map((keyName) =>
      keyName in saved
        ? { keyName, configured: true, maskedHint: saved[keyName] ?? null, updatedAt: UPDATED }
        : { keyName, configured: false, maskedHint: null, updatedAt: null },
    ),
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function errorResponse(code: string, status: number, headers: Record<string, string> = {}): Response {
  return jsonResponse({ code, message: 'SERVER MESSAGE MUST NOT SHOW' }, status, headers);
}

function htmlResponse(status: number): Response {
  return new Response('<html><body>bad gateway</body></html>', {
    status,
    headers: { 'content-type': 'text/html' },
  });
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

type Handler = (input: string | URL | Request, init: RequestInit | undefined) => Response | Promise<Response>;

interface HarnessState {
  secrets: { secrets: SecretItem[] };
  settings: { model: string; dailyLimitPerTenant: number; enabled: boolean };
  getSecrets?: Handler;
  getSarvam?: Handler;
  putSecret?: Handler;
  patchSarvam?: Handler;
  sarvamTest?: Handler;
  razorpayTest?: Handler;
}

function hintFor(value: string): string {
  return value.length >= 16 ? `••••${value.slice(-4)}` : '••••••••';
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  return typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
}

/** Stub fetch: signed-in `me` by default; every other URL answered explicitly or the call rejects. */
function stubApi(state: HarnessState) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/v1/admin/auth/me')) return Promise.resolve(jsonResponse({ admin: ADMIN }));
    if (url.includes('/v1/admin/integrations/secrets') && method === 'GET') {
      return Promise.resolve(state.getSecrets ? state.getSecrets(input, init) : jsonResponse(state.secrets));
    }
    if (url.includes('/v1/admin/integrations/secrets') && method === 'PUT') {
      if (state.putSecret) return Promise.resolve(state.putSecret(input, init));
      const body = bodyOf(init);
      const item: SecretItem = {
        keyName: body['keyName'] as SecretName,
        configured: true,
        maskedHint: hintFor(stringValue(body['value'])),
        updatedAt: UPDATED,
      };
      state.secrets = {
        secrets: state.secrets.secrets.map((s) => (s.keyName === item.keyName ? item : s)),
      };
      return Promise.resolve(jsonResponse(item));
    }
    if (url.includes('/v1/admin/integrations/sarvam/test')) {
      return Promise.resolve(state.sarvamTest ? state.sarvamTest(input, init) : jsonResponse({ ok: true }));
    }
    if (url.includes('/v1/admin/integrations/razorpay/test')) {
      return Promise.resolve(state.razorpayTest ? state.razorpayTest(input, init) : jsonResponse({ ok: true }));
    }
    if (url.includes('/v1/admin/integrations/sarvam') && method === 'GET') {
      return Promise.resolve(state.getSarvam ? state.getSarvam(input, init) : jsonResponse(state.settings));
    }
    if (url.includes('/v1/admin/integrations/sarvam') && method === 'PATCH') {
      if (state.patchSarvam) return Promise.resolve(state.patchSarvam(input, init));
      state.settings = { ...state.settings, ...bodyOf(init) };
      return Promise.resolve(jsonResponse(state.settings));
    }
    return Promise.reject(new Error(`unexpected ${method} ${url}`));
  });
  return fetchMock;
}

function makeState(overrides: Partial<HarnessState> = {}): HarnessState {
  return {
    secrets: secretsBody(),
    settings: { model: 'sarvam-105b', dailyLimitPerTenant: 10, enabled: false },
    ...overrides,
  };
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

function callList(fetchMock: FetchMock, urlPart: string, method?: string) {
  return fetchMock.mock.calls.filter(
    (call) =>
      urlOf(call[0]).includes(urlPart) &&
      (method === undefined || ((call[1]?.method ?? 'GET') === method)),
  );
}

function count(fetchMock: FetchMock, urlPart: string, method?: string): number {
  return callList(fetchMock, urlPart, method).length;
}

function bodies(fetchMock: FetchMock, urlPart: string, method: string): Array<Record<string, unknown>> {
  return callList(fetchMock, urlPart, method).map((call) => bodyOf(call[1]));
}

function renderPage(entry = '/admin/integrations') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  );
}

function secretInput(keyName: string): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>(`New value for ${keyName}`);
}

function rowOf(keyName: string): HTMLElement {
  const row = secretInput(keyName).parentElement?.parentElement;
  if (row === null || row === undefined) throw new Error('row not found');
  return row;
}

function storageText(): string {
  let text = document.cookie;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key !== null) text += localStorage.getItem(key) ?? '';
  }
  for (let index = 0; index < sessionStorage.length; index += 1) {
    const key = sessionStorage.key(index);
    if (key !== null) text += sessionStorage.getItem(key) ?? '';
  }
  return text;
}

async function readyPage(state: HarnessState = makeState()) {
  const fetchMock = stubApi(state);
  renderPage();
  await screen.findByLabelText('New value for SARVAM_API_KEY');
  await screen.findByRole('button', { name: 'Save Sarvam settings' });
  return { fetchMock, state };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe('adminErrorText new codes', () => {
  it('maps SECRET_NOT_CONFIGURED and the three RATE_LIMITED cases', () => {
    expect(adminErrorText(new AdminApiError('SECRET_NOT_CONFIGURED', 409, 'x', undefined))).toBe(
      'Save the key first.',
    );
    expect(adminErrorText(new AdminApiError('RATE_LIMITED', 429, 'x', 896))).toBe(
      'Too many tests. Try again in 15 minutes.',
    );
    expect(adminErrorText(new AdminApiError('RATE_LIMITED', 429, 'x', 30))).toBe(
      'Too many tests. Try again in 1 minute.',
    );
    expect(adminErrorText(new AdminApiError('RATE_LIMITED', 429, 'x', undefined))).toBe(
      'Too many tests. Try again later.',
    );
  });
});

describe('load', () => {
  it('shows h1 and Loading while both reads are pending, each called exactly once', async () => {
    const pendingSecrets = deferred<Response>();
    const pendingSarvam = deferred<Response>();
    const state = makeState({
      secrets: secretsBody(),
      settings: { model: 'sarvam-105b', dailyLimitPerTenant: 10, enabled: false },
      getSecrets: () => pendingSecrets.promise,
      getSarvam: () => pendingSarvam.promise,
    });
    const fetchMock = stubApi(state);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'AI and integrations' })).toBeTruthy();
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    await vi.waitFor(() => {
      expect(count(fetchMock, '/integrations/secrets', 'GET')).toBe(1);
      expect(count(fetchMock, '/integrations/sarvam', 'GET')).toBe(1);
    });

    pendingSecrets.resolve(jsonResponse(state.secrets));
    pendingSarvam.resolve(jsonResponse(state.settings));
    expect(await screen.findByLabelText('New value for SARVAM_API_KEY')).toBeTruthy();
    expect(count(fetchMock, '/integrations/secrets', 'GET')).toBe(1);
    expect(count(fetchMock, '/integrations/sarvam', 'GET')).toBe(1);
    expect(count(fetchMock, '/integrations/sarvam/test', 'POST')).toBe(0);
  });

  const invalidBodies: Array<{ name: string; secrets?: () => Response; sarvam?: () => Response }> = [
    {
      name: 'five secret items',
      secrets: () => jsonResponse({ secrets: secretsBody().secrets.slice(0, 5) }),
    },
    {
      name: 'an unknown key name',
      secrets: () =>
        jsonResponse({
          secrets: secretsBody().secrets.map((s, i) =>
            i === 0 ? { ...s, keyName: 'UNKNOWN_KEY' } : s,
          ),
        }),
    },
    {
      name: 'configured true with a null hint',
      secrets: () =>
        jsonResponse({
          secrets: secretsBody().secrets.map((s, i) =>
            i === 0 ? { keyName: s.keyName, configured: true, maskedHint: null, updatedAt: UPDATED } : s,
          ),
        }),
    },
    {
      name: 'an unknown model',
      sarvam: () => jsonResponse({ model: 'sarvam-999', dailyLimitPerTenant: 10, enabled: false }),
    },
  ];
  for (const bad of invalidBodies) {
    it(`shows the load failure for ${bad.name}, and Try again loads again`, async () => {
      let failed = true;
      const state = makeState({
        secrets: state0Secrets(),
        settings: { model: 'sarvam-105b', dailyLimitPerTenant: 10, enabled: false },
      });
      function state0Secrets() {
        return secretsBody();
      }
      state.getSecrets = () => {
        if (bad.secrets && failed) return bad.secrets();
        return jsonResponse(state.secrets);
      };
      state.getSarvam = () => {
        if (bad.sarvam && failed) return bad.sarvam();
        return jsonResponse(state.settings);
      };
      stubApi(state);
      renderPage();

      expect(
        await screen.findByText('Could not reach PhirSe. Check your connection and try again.'),
      ).toBeTruthy();
      expect(screen.queryByLabelText('New value for SARVAM_API_KEY')).toBeNull();
      expect(document.body.textContent).not.toContain('SERVER MESSAGE');

      failed = false;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByLabelText('New value for SARVAM_API_KEY')).toBeTruthy();
    });
  }

  it('shows the load failure on a 500 and on a network failure, then loads on retry', async () => {
    for (const failure of [() => errorResponse('INTERNAL_ERROR', 500), () => Promise.reject(new TypeError('Failed to fetch'))]) {
      const state = makeState();
      let fail = true;
      state.getSecrets = () => (fail ? (failure as () => Response)() : jsonResponse(state.secrets));
      stubApi(state);
      const view = renderPage();
      expect(
        await screen.findByText('Could not reach PhirSe. Check your connection and try again.'),
      ).toBeTruthy();
      fail = false;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByLabelText('New value for SARVAM_API_KEY')).toBeTruthy();
      view.unmount();
    }
  });

  it('a 401 on load shows sign-in with the ended note', async () => {
    const state = makeState();
    state.getSecrets = () => errorResponse('UNAUTHENTICATED', 401);
    stubApi(state);
    renderPage();
    expect(await screen.findByText('Your session ended. Sign in again.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
  });
});

describe('ready, nothing saved', () => {
  it('shows six rows in order in three groups with everything disabled', async () => {
    const { fetchMock } = await readyPage();

    expect(screen.getByText('Keys are saved encrypted and cannot be shown again. To change a key, save a new one.')).toBeTruthy();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Sarvam AI', 'Sarvam AI keys', 'Meta WhatsApp keys', 'Razorpay keys']);
    const names = [...document.querySelectorAll('span.font-mono')]
      .map((el) => el.textContent)
      .filter((t) => (SECRET_ORDER as readonly string[]).includes(t));
    expect(names).toEqual([...SECRET_ORDER]);
    expect(screen.getAllByText('Not saved')).toHaveLength(6);
    for (const name of SECRET_ORDER) {
      const button = screen.getByRole<HTMLButtonElement>('button', { name: `Save ${name}` });
      expect(button.disabled).toBe(true);
    }
    const checkbox = screen.getByLabelText<HTMLInputElement>('Turn Sarvam on');
    expect(checkbox.disabled).toBe(true);
    expect(screen.getByText('Save the Sarvam API key first.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test Sarvam connection' }).disabled).toBe(true);
    expect(screen.getByText('Save the key first.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test Razorpay connection' }).disabled).toBe(true);
    expect(screen.getByText('Save the key ID and key secret first.')).toBeTruthy();
    expect(screen.getByText('No connection test yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Meta.*test/i })).toBeNull();
    expect(screen.queryByText(/Test Meta/)).toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(fetchMock.mock.calls.every((c) => !urlOf(c[0]).includes('/v1/platform/status'))).toBe(true);
  });
});

describe('ready, some saved', () => {
  it('shows Saved with hint and Replace, enables Sarvam checkbox and Sarvam test', async () => {
    await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));

    const row = rowOf('SARVAM_API_KEY');
    expect(within(row).getByText('Saved')).toBeTruthy();
    expect(within(row).getByText('••••abcd')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Replace SARVAM_API_KEY' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Turn Sarvam on').disabled).toBe(false);
    expect(screen.queryByText('Save the Sarvam API key first.')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test Sarvam connection' }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test Razorpay connection' }).disabled).toBe(true);
  });

  it('enables the Razorpay test only when both Razorpay keys are saved', async () => {
    stubApi(makeState({ secrets: secretsBody({ RAZORPAY_KEY_ID: '••••FAKE' }) }));
    renderPage();
    await screen.findByLabelText('New value for SARVAM_API_KEY');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test Razorpay connection' }).disabled).toBe(true);
    expect(screen.getByText('Save the key ID and key secret first.')).toBeTruthy();
  });

  it('enables the Razorpay test when both keys are saved, regardless of the webhook secret', async () => {
    await readyPage(
      makeState({
        secrets: secretsBody({ RAZORPAY_KEY_ID: '••••FAKE', RAZORPAY_KEY_SECRET: '••••c123' }),
      }),
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test Razorpay connection' }).disabled).toBe(false);
    expect(screen.queryByText('Save the key ID and key secret first.')).toBeNull();
  });
});

const LEAK_VALUE = 'distinctive-fake-value-9876543210zz';
const LEAK_TOKEN = '9876543210';

describe('secret rows: first save', () => {
  it('sends exactly one trimmed PUT with no dialog, shows Saved., clears the input, reloads', async () => {
    const { fetchMock } = await readyPage();
    const input = secretInput('SARVAM_API_KEY');
    fireEvent.change(input, { target: { value: `  ${LEAK_VALUE}  ` } });
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save SARVAM_API_KEY' });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(1);
    expect(bodies(fetchMock, '/integrations/secrets', 'PUT')).toEqual([
      { keyName: 'SARVAM_API_KEY', value: LEAK_VALUE },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(secretInput('SARVAM_API_KEY').value).toBe('');
    expect(within(rowOf('SARVAM_API_KEY')).getByText('Saved')).toBeTruthy();
    expect(within(rowOf('SARVAM_API_KEY')).getByText('••••10zz')).toBeTruthy();
    expect(count(fetchMock, '/integrations/secrets', 'GET')).toBe(2);
    expect(count(fetchMock, '/integrations/sarvam', 'GET')).toBe(2);
  });

  it('while pending the button is busy, the input is disabled, and a second click sends nothing', async () => {
    const pending = deferred<Response>();
    const state = makeState({ putSecret: () => pending.promise });
    const { fetchMock } = await readyPage(state);
    const input = secretInput('SARVAM_API_KEY');
    fireEvent.change(input, { target: { value: LEAK_VALUE } });
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save SARVAM_API_KEY' });
    fireEvent.click(save);

    await vi.waitFor(() => {
      expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(1);
    });
    expect(save.textContent).toBe('Saving');
    expect(input.disabled).toBe(true);
    fireEvent.click(save);
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(1);

    pending.resolve(
      jsonResponse({ keyName: 'SARVAM_API_KEY', configured: true, maskedHint: '••••10zz', updatedAt: UPDATED }),
    );
    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();
  });

  it('nothing is sent while typing', async () => {
    const { fetchMock } = await readyPage();
    const before = fetchMock.mock.calls.length;
    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: 'typed-but-not-saved-1234' } });
    fireEvent.change(secretInput('META_WABA_TOKEN'), { target: { value: 'another-typed-value-5678' } });
    expect(fetchMock.mock.calls.length).toBe(before);
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
  });

  it('after a successful save a second save on the same row works through Replace', async () => {
    const { fetchMock } = await readyPage();
    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: LEAK_VALUE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));
    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();

    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: 'second-fake-value-5555zzzz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace SARVAM_API_KEY' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace key' }));
    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();
    expect(within(rowOf('SARVAM_API_KEY')).getByText('••••zzzz')).toBeTruthy();
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(2);
  });
});

describe('secret rows: replace dialog', () => {
  async function openReplace() {
    const setup = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    const input = secretInput('SARVAM_API_KEY');
    fireEvent.change(input, { target: { value: 'replacement-fake-value-7777qqqq' } });
    const replaceButton = screen.getByRole<HTMLButtonElement>('button', { name: 'Replace SARVAM_API_KEY' });
    replaceButton.focus();
    fireEvent.click(replaceButton);
    return { ...setup, input };
  }

  it('opens with exact copy and focus on Cancel, and sends nothing yet', async () => {
    const { fetchMock } = await openReplace();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Replace this key?' })).toBeTruthy();
    expect(
      within(dialog).getByText('The saved key stops being used as soon as you confirm. This cannot be undone.'),
    ).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
  });

  it('Cancel sends nothing and keeps the typed value', async () => {
    const { fetchMock, input } = await openReplace();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(await vi.waitFor(() => screen.queryByRole('dialog'))).toBeNull();
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
    expect(secretInput('SARVAM_API_KEY').value).toBe('replacement-fake-value-7777qqqq');
    expect(input.value).toBe('replacement-fake-value-7777qqqq');
  });

  it('Escape sends nothing, keeps the value, and returns focus to Replace', async () => {
    const { fetchMock } = await openReplace();
    const scrim = document.querySelector('[data-testid="dialog-scrim"]');
    if (scrim === null) throw new Error('scrim missing');
    fireEvent.keyDown(scrim, { key: 'Escape' });
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
    expect(secretInput('SARVAM_API_KEY').value).toBe('replacement-fake-value-7777qqqq');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Replace SARVAM_API_KEY');
  });

  it('the scrim sends nothing and keeps the typed value', async () => {
    const { fetchMock } = await openReplace();
    const scrim = document.querySelector('[data-testid="dialog-scrim"]');
    if (scrim === null) throw new Error('scrim missing');
    fireEvent.click(scrim);
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
    expect(secretInput('SARVAM_API_KEY').value).toBe('replacement-fake-value-7777qqqq');
  });

  it('confirm sends the PUT and applies the after-success rules', async () => {
    const { fetchMock } = await openReplace();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace key' }));
    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(1);
    expect(bodies(fetchMock, '/integrations/secrets', 'PUT')).toEqual([
      { keyName: 'SARVAM_API_KEY', value: 'replacement-fake-value-7777qqqq' },
    ]);
    expect(secretInput('SARVAM_API_KEY').value).toBe('');
    expect(within(rowOf('SARVAM_API_KEY')).getByText('••••qqqq')).toBeTruthy();
  });
});

describe('secret rows: the value never leaks', () => {
  it('after a successful save the value is nowhere in the DOM, inputs, storage or cookie', async () => {
    await readyPage();
    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: LEAK_VALUE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));
    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();

    // outerHTML serializes the same markup (an existing source scan bans raw
    // HTML injection tokens in every file under src/, tests included).
    expect(document.body.outerHTML).not.toContain(LEAK_TOKEN);
    expect(document.body.textContent).not.toContain(LEAK_TOKEN);
    for (const el of document.querySelectorAll('input')) {
      expect(el.value).not.toContain(LEAK_TOKEN);
    }
    expect(storageText()).not.toContain(LEAK_TOKEN);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).not.toContain(LEAK_TOKEN);
  });

  it('after a failed save the input keeps the value but it appears nowhere else', async () => {
    const state = makeState({ putSecret: () => errorResponse('VALIDATION_ERROR', 400) });
    await readyPage(state);
    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: LEAK_VALUE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));

    const alert = await within(rowOf('SARVAM_API_KEY')).findByRole('alert');
    expect(alert.textContent).toBe('Check the value and try again.');
    expect(secretInput('SARVAM_API_KEY').value).toBe(LEAK_VALUE);
    expect(document.body.textContent).not.toContain(LEAK_TOKEN);
    const clone = document.body.cloneNode(true) as HTMLElement;
    clone.querySelector('#secret-SARVAM_API_KEY')?.remove();
    expect(clone.outerHTML).not.toContain(LEAK_TOKEN);
    for (const el of document.querySelectorAll('input')) {
      if (el.id !== 'secret-SARVAM_API_KEY') expect(el.value).not.toContain(LEAK_TOKEN);
    }
    expect(storageText()).not.toContain(LEAK_TOKEN);
  });

  it('a 401 on save clears the value and ends the session', async () => {
    const state = makeState({ putSecret: () => errorResponse('UNAUTHENTICATED', 401) });
    await readyPage(state);
    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: LEAK_VALUE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));
    expect(await screen.findByText('Your session ended. Sign in again.')).toBeTruthy();
    expect(document.body.textContent).not.toContain(LEAK_TOKEN);
    expect(storageText()).not.toContain(LEAK_TOKEN);
  });
});

describe('secret rows: client-side rejection', () => {
  const rejected: Array<{ name: string; value: string }> = [
    { name: '7 characters', value: 'abc1234' },
    { name: '2049 characters', value: 'a'.repeat(2049) },
    { name: 'a space inside', value: 'abcd efgh1234' },
    { name: 'a tab inside', value: 'abcd\tefgh1234' },
  ];
  for (const bad of rejected) {
    it(`rejects ${bad.name} with the alert linked to the input and sends nothing`, async () => {
      const { fetchMock } = await readyPage();
      const input = secretInput('SARVAM_API_KEY');
      fireEvent.change(input, { target: { value: bad.value } });
      fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));
      const alert = await within(rowOf('SARVAM_API_KEY')).findByRole('alert');
      expect(alert.textContent).toBe('Check the value and try again.');
      expect(alert.id).toBe('secret-SARVAM_API_KEY-error');
      expect(input.getAttribute('aria-describedby')).toBe(alert.id);
      expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
    });
  }

  it('only spaces leaves the button disabled and sends nothing', async () => {
    const { fetchMock } = await readyPage();
    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: '        ' } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save SARVAM_API_KEY' }).disabled).toBe(true);
    expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(0);
  });
});

describe('secret rows: save failures stay in their row', () => {
  const failures: Array<{ name: string; put: Handler; text: string }> = [
    {
      name: '400 VALIDATION_ERROR',
      put: () => errorResponse('VALIDATION_ERROR', 400),
      text: 'Check the value and try again.',
    },
    {
      name: 'an unknown error code',
      put: () => errorResponse('SOMETHING_UNEXPECTED', 400),
      text: 'Something went wrong. Try again.',
    },
    {
      name: 'a network failure',
      put: () => Promise.reject(new TypeError('Failed to fetch')),
      text: 'Could not reach PhirSe. Check your connection and try again.',
    },
    {
      name: 'a 502 with an HTML body',
      put: () => htmlResponse(502),
      text: 'Could not reach PhirSe. Check your connection and try again.',
    },
    {
      name: 'RATE_LIMITED',
      put: () => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '120' }),
      text: 'Too many tests. Try again in 2 minutes.',
    },
  ];
  for (const failure of failures) {
    it(`${failure.name} shows its mapped text under that row only; another row still saves`, async () => {
      const state = makeState();
      let failSarvam = true;
      state.putSecret = (input, init) => {
        const body = bodyOf(init);
        if (body['keyName'] === 'SARVAM_API_KEY' && failSarvam) return failure.put(input, init);
        const item: SecretItem = {
          keyName: body['keyName'] as SecretName,
          configured: true,
          maskedHint: hintFor(stringValue(body['value'])),
          updatedAt: UPDATED,
        };
        state.secrets = { secrets: state.secrets.secrets.map((s) => (s.keyName === item.keyName ? item : s)) };
        return jsonResponse(item);
      };
      const { fetchMock } = await readyPage(state);

      fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: 'first-fake-value-1111aaaa' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));
      const alert = await within(rowOf('SARVAM_API_KEY')).findByRole('alert');
      expect(alert.textContent).toBe(failure.text);
      expect(document.body.textContent).not.toContain('SERVER MESSAGE MUST NOT SHOW');
      expect(secretInput('SARVAM_API_KEY').value).toBe('first-fake-value-1111aaaa');
      expect(within(rowOf('META_WABA_TOKEN')).queryByRole('alert')).toBeNull();
      expect(screen.getAllByRole('alert')).toHaveLength(1);

      failSarvam = false;
      fireEvent.change(secretInput('META_WABA_TOKEN'), { target: { value: 'meta-fake-value-2222bbbb' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save META_WABA_TOKEN' }));
      expect(await within(rowOf('META_WABA_TOKEN')).findByText('Saved.')).toBeTruthy();
      expect(count(fetchMock, '/integrations/secrets', 'PUT')).toBe(2);
    });
  }
});

describe('after a successful save', () => {
  it('a failed reload keeps the page and the Saved. line, shows the reload error, and Try again recovers', async () => {
    const state = makeState();
    let secretsGetCalls = 0;
    state.getSecrets = () => {
      secretsGetCalls += 1;
      if (secretsGetCalls === 2) return Promise.reject(new TypeError('Failed to fetch'));
      return jsonResponse(state.secrets);
    };
    await readyPage(state);

    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: LEAK_VALUE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));

    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sarvam AI keys' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'AI and integrations' })).toBeTruthy();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Could not reach PhirSe. Check your connection and try again.');
    expect(secretInput('SARVAM_API_KEY').value).toBe('');
    expect(document.querySelectorAll('h1')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(within(rowOf('SARVAM_API_KEY')).getByText('••••10zz')).toBeTruthy();
    expect(secretsGetCalls).toBe(3);
  });

  it('a failed reload after a Sarvam settings save keeps its Saved. line and values', async () => {
    const state = makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) });
    let sarvamGetCalls = 0;
    state.getSarvam = () => {
      sarvamGetCalls += 1;
      if (sarvamGetCalls === 2) return Promise.reject(new TypeError('Failed to fetch'));
      return jsonResponse(state.settings);
    };
    await readyPage(state);

    fireEvent.change(screen.getByLabelText('Daily AI copy limit per cafe'), { target: { value: '42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));

    expect(await screen.findByText('Saved.')).toBeTruthy();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Could not reach PhirSe. Check your connection and try again.');
    expect(screen.getByLabelText<HTMLInputElement>('Daily AI copy limit per cafe').value).toBe('42');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(screen.getByText('Saved.')).toBeTruthy();
  });
});

describe('Sarvam settings form', () => {
  it('starts from the saved settings with Save disabled and the model help text', async () => {
    await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    expect(screen.getByRole('heading', { name: 'Sarvam AI' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Model').value).toBe('sarvam-105b');
    expect(
      screen.getByText(
        'sarvam-105b is the general model with reasoning off. sarvam-105b-conversations writes crisp, colloquial Hindi and Hinglish.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Daily AI copy limit per cafe').value).toBe('10');
    expect(screen.getByLabelText<HTMLInputElement>('Turn Sarvam on').checked).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save Sarvam settings' }).disabled).toBe(true);
  });

  it('change only the model sends exactly {"model":"sarvam-105b-conversations"}', async () => {
    const { fetchMock } = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sarvam-105b-conversations' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(bodies(fetchMock, '/integrations/sarvam', 'PATCH')).toEqual([{ model: 'sarvam-105b-conversations' }]);
    expect(count(fetchMock, '/integrations/secrets', 'GET')).toBe(2);
    expect(count(fetchMock, '/integrations/sarvam', 'GET')).toBe(2);
  });

  it('change only the limit to " 50 " sends exactly {"dailyLimitPerTenant":50}', async () => {
    const { fetchMock } = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    fireEvent.change(screen.getByLabelText('Daily AI copy limit per cafe'), { target: { value: ' 50 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(bodies(fetchMock, '/integrations/sarvam', 'PATCH')).toEqual([{ dailyLimitPerTenant: 50 }]);
  });

  it('ticking Turn Sarvam on (key saved) sends exactly {"enabled":true}; the label row is tappable', async () => {
    const { fetchMock } = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    await vi.waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Turn Sarvam on').disabled).toBe(false);
    });
    fireEvent.click(screen.getByText('Turn Sarvam on'));
    expect(screen.getByLabelText<HTMLInputElement>('Turn Sarvam on').checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(bodies(fetchMock, '/integrations/sarvam', 'PATCH')).toEqual([{ enabled: true }]);
  });

  it('changing all three sends one request with three keys and never sends enabled unchanged', async () => {
    const { fetchMock } = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sarvam-105b-conversations' } });
    fireEvent.change(screen.getByLabelText('Daily AI copy limit per cafe'), { target: { value: '30' } });
    fireEvent.click(screen.getByLabelText('Turn Sarvam on'));
    fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(bodies(fetchMock, '/integrations/sarvam', 'PATCH')).toEqual([
      { model: 'sarvam-105b-conversations', dailyLimitPerTenant: 30, enabled: true },
    ]);
  });

  it('change a field and change it back disables Save again', async () => {
    const { fetchMock } = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save Sarvam settings' });
    fireEvent.change(screen.getByLabelText('Daily AI copy limit per cafe'), { target: { value: '99' } });
    await vi.waitFor(() => {
      expect(save.disabled).toBe(false);
    });
    fireEvent.change(screen.getByLabelText('Daily AI copy limit per cafe'), { target: { value: '10' } });
    await vi.waitFor(() => {
      expect(save.disabled).toBe(true);
    });
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sarvam-105b-conversations' } });
    await vi.waitFor(() => {
      expect(save.disabled).toBe(false);
    });
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sarvam-105b' } });
    await vi.waitFor(() => {
      expect(save.disabled).toBe(true);
    });
    expect(count(fetchMock, '/integrations/sarvam', 'PATCH')).toBe(0);
  });

  const badLimits = ['0', '1001', '1.5', 'abc', ''];
  for (const bad of badLimits) {
    it(`client-rejects limit ${JSON.stringify(bad)} and sends nothing`, async () => {
      const { fetchMock } = await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }) }));
      const limit = screen.getByLabelText<HTMLInputElement>('Daily AI copy limit per cafe');
      fireEvent.change(limit, { target: { value: bad } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('Check the fields and try again.');
      expect(limit.getAttribute('aria-describedby')).toBe(alert.id);
      expect(count(fetchMock, '/integrations/sarvam', 'PATCH')).toBe(0);
    });
  }

  it('a server 409 SECRET_NOT_CONFIGURED shows Save the key first. and keeps the checkbox as typed', async () => {
    const state = makeState({
      secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }),
      patchSarvam: () => errorResponse('SECRET_NOT_CONFIGURED', 409),
    });
    await readyPage(state);
    const checkbox = screen.getByLabelText<HTMLInputElement>('Turn Sarvam on');
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save Sarvam settings' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Save the key first.');
    expect(screen.getByLabelText<HTMLInputElement>('Turn Sarvam on').checked).toBe(true);
    expect(document.body.textContent).not.toContain('SERVER MESSAGE');
  });

  it('busy state reads Saving and a second submit sends nothing', async () => {
    const pending = deferred<Response>();
    const state = makeState({
      secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }),
      patchSarvam: () => pending.promise,
    });
    const { fetchMock } = await readyPage(state);
    fireEvent.change(screen.getByLabelText('Daily AI copy limit per cafe'), { target: { value: '77' } });
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save Sarvam settings' });
    fireEvent.click(save);
    await vi.waitFor(() => {
      expect(count(fetchMock, '/integrations/sarvam', 'PATCH')).toBe(1);
    });
    expect(save.textContent).toBe('Saving');
    fireEvent.submit(save.closest('form') as HTMLFormElement);
    expect(count(fetchMock, '/integrations/sarvam', 'PATCH')).toBe(1);
    pending.resolve(jsonResponse({ model: 'sarvam-105b', dailyLimitPerTenant: 77, enabled: false }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });
});

describe('connection test buttons', () => {
  const sarvamResults: Array<{ body: unknown; text: string }> = [
    { body: { ok: true }, text: 'Connected. Sarvam accepted the key.' },
    { body: { ok: false, reason: 'REJECTED_KEY' }, text: 'Sarvam refused the key. Check it and save it again.' },
    { body: { ok: false, reason: 'VENDOR_LIMIT' }, text: 'Sarvam is limiting requests. Try again in a few minutes.' },
    { body: { ok: false, reason: 'UNREACHABLE' }, text: 'Could not reach Sarvam. Try again.' },
    { body: { ok: false, reason: 'UNEXPECTED_RESPONSE' }, text: 'Sarvam answered in a way we did not expect. Try again later.' },
  ];
  for (const result of sarvamResults) {
    it(`Sarvam test result shows exactly: ${result.text}`, async () => {
      const state = makeState({
        secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }),
        sarvamTest: () => jsonResponse(result.body),
      });
      const { fetchMock } = await readyPage(state);
      fireEvent.click(screen.getByRole('button', { name: 'Test Sarvam connection' }));
      const status = await screen.findByRole('status');
      expect(status.textContent).toBe(result.text);
      const calls = callList(fetchMock, '/integrations/sarvam/test', 'POST');
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[1]?.body ?? null).toBeNull();
    });
  }

  const razorpayResults: Array<{ body: unknown; text: string }> = [
    { body: { ok: true }, text: 'Connected. Razorpay accepted the keys.' },
    { body: { ok: false, reason: 'REJECTED_KEY' }, text: 'Razorpay refused the keys. Check them and save them again.' },
    { body: { ok: false, reason: 'VENDOR_LIMIT' }, text: 'Razorpay is limiting requests. Try again in a few minutes.' },
    { body: { ok: false, reason: 'UNREACHABLE' }, text: 'Could not reach Razorpay. Try again.' },
    { body: { ok: false, reason: 'UNEXPECTED_RESPONSE' }, text: 'Razorpay answered in a way we did not expect. Try again later.' },
  ];
  for (const result of razorpayResults) {
    it(`Razorpay test result shows exactly: ${result.text}`, async () => {
      const state = makeState({
        secrets: secretsBody({ RAZORPAY_KEY_ID: '••••FAKE', RAZORPAY_KEY_SECRET: '••••c123' }),
        razorpayTest: () => jsonResponse(result.body),
      });
      const { fetchMock } = await readyPage(state);
      fireEvent.click(screen.getByRole('button', { name: 'Test Razorpay connection' }));
      const status = await screen.findByRole('status');
      expect(status.textContent).toBe(result.text);
      const calls = callList(fetchMock, '/integrations/razorpay/test', 'POST');
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[1]?.body ?? null).toBeNull();
    });
  }

  it('busy reads Testing, a second click sends nothing, and the line stays until the next test', async () => {
    const pending = deferred<Response>();
    let handler: Handler = () => pending.promise;
    const state = makeState({
      secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }),
      sarvamTest: (input, init) => handler(input, init),
    });
    const { fetchMock } = await readyPage(state);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Test Sarvam connection' });
    fireEvent.click(button);
    await vi.waitFor(() => {
      expect(count(fetchMock, '/integrations/sarvam/test', 'POST')).toBe(1);
    });
    expect(button.textContent).toBe('Testing');
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(count(fetchMock, '/integrations/sarvam/test', 'POST')).toBe(1);

    pending.resolve(jsonResponse({ ok: true }));
    expect((await screen.findByRole('status')).textContent).toBe('Connected. Sarvam accepted the key.');
    expect(screen.getByText('Connected. Sarvam accepted the key.')).toBeTruthy();

    handler = () => jsonResponse({ ok: false, reason: 'UNREACHABLE' });
    fireEvent.click(screen.getByRole('button', { name: 'Test Sarvam connection' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('Could not reach Sarvam. Try again.');
    });
    expect(screen.queryByText('Connected. Sarvam accepted the key.')).toBeNull();
  });

  it('the Sarvam and Razorpay status lines are independent', async () => {
    const state = makeState({
      secrets: secretsBody({
        SARVAM_API_KEY: '••••abcd',
        RAZORPAY_KEY_ID: '••••FAKE',
        RAZORPAY_KEY_SECRET: '••••c123',
      }),
      sarvamTest: () => jsonResponse({ ok: true }),
      razorpayTest: () => jsonResponse({ ok: false, reason: 'REJECTED_KEY' }),
    });
    await readyPage(state);
    fireEvent.click(screen.getByRole('button', { name: 'Test Sarvam connection' }));
    expect((await screen.findByText('Connected. Sarvam accepted the key.')).getAttribute('role')).toBe('status');
    fireEvent.click(screen.getByRole('button', { name: 'Test Razorpay connection' }));
    expect(
      (await screen.findByText('Razorpay refused the keys. Check them and save them again.')).getAttribute('role'),
    ).toBe('status');
    expect(screen.getByText('Connected. Sarvam accepted the key.')).toBeTruthy();
  });

  const testFailures: Array<{ name: string; handler: Handler; text: string }> = [
    {
      name: '409 SECRET_NOT_CONFIGURED',
      handler: () => errorResponse('SECRET_NOT_CONFIGURED', 409),
      text: 'Save the key first.',
    },
    {
      name: '429 with Retry-After 896',
      handler: () => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '896' }),
      text: 'Too many tests. Try again in 15 minutes.',
    },
    {
      name: '429 with Retry-After 30',
      handler: () => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '30' }),
      text: 'Too many tests. Try again in 1 minute.',
    },
    {
      name: '429 with no header',
      handler: () => errorResponse('RATE_LIMITED', 429),
      text: 'Too many tests. Try again later.',
    },
    {
      name: 'a network failure',
      handler: () => Promise.reject(new TypeError('Failed to fetch')),
      text: 'Could not reach PhirSe. Check your connection and try again.',
    },
  ];
  for (const failure of testFailures) {
    it(`Sarvam test ${failure.name} maps to its exact text in an alert under the button`, async () => {
      const state = makeState({
        secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }),
        sarvamTest: failure.handler,
      });
      await readyPage(state);
      const button = screen.getByRole('button', { name: 'Test Sarvam connection' });
      fireEvent.click(button);
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe(failure.text);
      expect(button.getAttribute('aria-describedby')).toBe(alert.id);
      expect(document.body.textContent).not.toContain('SERVER MESSAGE');
      expect(screen.queryByRole('status')).toBeNull();
    });
  }

  it('a 401 whle testing ends the session with the sign-in note', async () => {
    const state = makeState({
      secrets: secretsBody({ SARVAM_API_KEY: '••••abcd' }),
      sarvamTest: () => errorResponse('UNAUTHENTICATED', 401),
    });
    await readyPage(state);
    fireEvent.click(screen.getByRole('button', { name: 'Test Sarvam connection' }));
    expect(await screen.findByText('Your session ended. Sign in again.')).toBeTruthy();
  });

  it('no test is sent on load, on save, or after 30 fake minutes', async () => {
    const { fetchMock } = await readyPage();
    expect(count(fetchMock, '/test', 'POST')).toBe(0);

    fireEvent.change(secretInput('SARVAM_API_KEY'), { target: { value: LEAK_VALUE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SARVAM_API_KEY' }));
    expect(await within(rowOf('SARVAM_API_KEY')).findByText('Saved.')).toBeTruthy();
    expect(count(fetchMock, '/test', 'POST')).toBe(0);

    const total = fetchMock.mock.calls.length;
    vi.useFakeTimers();
    vi.advanceTimersByTime(30 * 60 * 1000);
    vi.useRealTimers();
    expect(fetchMock.mock.calls.length).toBe(total);
    expect(count(fetchMock, '/test', 'POST')).toBe(0);
  });
});

describe('text injection through maskedHint', () => {
  it('renders the hint as visible text and creates no img element', async () => {
    const payload = '<img src=x onerror=alert(1)>';
    await readyPage(makeState({ secrets: secretsBody({ SARVAM_API_KEY: payload }) }));
    expect(screen.getByText(payload)).toBeTruthy();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });
});

describe('accessibility', () => {
  it('every secret input is a password field with autocomplete off and a label', async () => {
    await readyPage();
    for (const name of SECRET_ORDER) {
      const input = secretInput(name);
      expect(input.getAttribute('type')).toBe('password');
      expect(input.getAttribute('autocomplete')).toBe('off');
    }
    expect(screen.getByLabelText('Model')).toBeTruthy();
    expect(screen.getByLabelText('Daily AI copy limit per cafe')).toBeTruthy();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });
});

describe('navigation, guard and isolation', () => {
  it('three links in each nav with aria-current following the route', async () => {
    await readyPage();
    for (const label of ['Launch gate', 'Pricing', 'AI and integrations']) {
      expect(screen.getAllByRole('link', { name: label })).toHaveLength(2);
    }
    const current = screen.getAllByRole('link', { name: 'AI and integrations' });
    for (const link of current) expect(link.getAttribute('aria-current')).toBe('page');
    for (const label of ['Launch gate', 'Pricing']) {
      for (const link of screen.getAllByRole('link', { name: label })) {
        expect(link.getAttribute('aria-current')).toBeNull();
      }
    }
    expect(screen.getAllByText('AI and integrations').length).toBeGreaterThanOrEqual(3);
  });

  it('signed out, /admin/integrations redirects to sign-in and calls only me', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) return Promise.resolve(errorResponse('UNAUTHENTICATED', 401));
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    const urls = fetchMock.mock.calls.map((c) => urlOf(c[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/v1/admin/auth/me');
  });

  it('signed in, the page calls me, secrets and sarvam only', async () => {
    const { fetchMock } = await readyPage();
    const urls = fetchMock.mock.calls.map((c) => urlOf(c[0]));
    expect(urls.some((u) => u.includes('/v1/admin/auth/me'))).toBe(true);
    expect(urls.some((u) => u.includes('/integrations/secrets'))).toBe(true);
    expect(urls.some((u) => u.includes('/integrations/sarvam'))).toBe(true);
    expect(urls.every((u) => !u.includes('/v1/platform/status'))).toBe(true);
    expect(urls.every((u) => !u.includes('/integrations/test'))).toBe(true);
  });
});

describe('source scan', () => {
  it('no banned markup, storage or console calls in the new files', () => {
    const banned = ['dangerouslySet' + 'InnerHTML', 'inner' + 'HTML', 'local' + 'Storage', 'session' + 'Storage', 'con' + 'sole.'];
    const files = ['Integrations.tsx', 'SecretRow.tsx', 'SarvamSettings.tsx', 'TestButton.tsx', 'errors.ts'];
    for (const file of files) {
      const text = readFileSync(join(process.cwd(), 'src/admin', file), 'utf8');
      for (const needle of banned) {
        expect(text.includes(needle), `${file} must not contain ${needle}`).toBe(false);
      }
    }
  });
});
