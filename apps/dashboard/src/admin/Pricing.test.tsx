import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };

const VALID_VALUES = {
  basePlanPaise: 99900,
  proPlanPaise: 199900,
  baseOtpQuota: 500,
  proOtpQuota: 2000,
  otpOveragePaise: 150,
  whatsappMarketingPaise: 80,
};

type MoneyValues = typeof VALID_VALUES;

function makeVersion(values: Partial<MoneyValues> = {}, overrides: { id?: string; activeFrom?: string } = {}) {
  return {
    id: '123e4567-e89b-42d3-a456-426614174001',
    configuredByAdminId: ADMIN.id,
    activeFrom: '2026-12-13T00:00:00.000Z',
    ...VALID_VALUES,
    ...values,
    ...overrides,
  };
}

const oneVersion = makeVersion();
const threeVersions = [
  makeVersion({}, { id: '123e4567-e89b-42d3-a456-426614174001', activeFrom: '2026-12-13T12:00:00.000Z' }),
  makeVersion(
    { basePlanPaise: 109950, baseOtpQuota: 600, proOtpQuota: 2500 },
    { id: '123e4567-e89b-42d3-a456-426614174002', activeFrom: '2026-12-13T23:30:00.000Z' },
  ),
  makeVersion(
    {
      basePlanPaise: 150000,
      proPlanPaise: 250000,
      baseOtpQuota: 1000,
      proOtpQuota: 3000,
      otpOveragePaise: 200,
      whatsappMarketingPaise: 100,
    },
    { id: '123e4567-e89b-42d3-a456-426614174003', activeFrom: '2026-12-14T00:30:00.000Z' },
  ),
];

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

function callsFor(fetchMock: ReturnType<typeof vi.fn>, urlPart: string, method?: string) {
  return fetchMock.mock.calls.filter(
    (call) =>
      urlOf(call[0] as string | URL | Request).includes(urlPart) &&
      (method === undefined || ((call[1] as RequestInit | undefined)?.method ?? 'GET') === method),
  );
}

function meCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return callsFor(fetchMock, '/v1/admin/auth/me');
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

function renderPage(path = '/admin/pricing') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

interface StubOverrides {
  me?: () => Response | Promise<Response>;
  get?: () => Response | Promise<Response>;
  post?: (body: Record<string, unknown>) => Response | Promise<Response>;
}

/** Stub fetch; every request must be answered explicitly or the test fails. */
function stubPricingApi(initial: ReturnType<typeof makeVersion>[], overrides: StubOverrides = {}) {
  let versions = initial;
  const postBodies: Array<Record<string, unknown>> = [];
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = (init)?.method ?? 'GET';
    if (url.includes('/v1/admin/auth/me')) {
      return Promise.resolve(overrides.me ? overrides.me() : jsonResponse({ admin: ADMIN }));
    }
    if (url.includes('/v1/admin/pricing') && method === 'GET') {
      return Promise.resolve(overrides.get ? overrides.get() : jsonResponse({ versions }));
    }
    if (url.includes('/v1/admin/pricing') && method === 'POST') {
      const body =
        typeof (init)?.body === 'string'
          ? (JSON.parse((init).body) as Record<string, unknown>)
          : {};
      postBodies.push(body);
      if (overrides.post) return Promise.resolve(overrides.post(body));
      const newVersion = {
        id: '123e4567-e89b-42d3-a456-42661417400e',
        configuredByAdminId: ADMIN.id,
        activeFrom: '2026-12-13T00:00:00.000Z',
        ...(body as MoneyValues),
      };
      versions = [newVersion, ...versions];
      return Promise.resolve(jsonResponse(newVersion, 201));
    }
    return Promise.reject(new Error(`unexpected request: ${method} ${url}`));
  });
  return {
    fetchMock,
    postBodies,
    pricingGetCalls: () => callsFor(fetchMock, '/v1/admin/pricing', 'GET').length,
    meCalls: () => meCalls(fetchMock).length,
    pricingPosts: () => callsFor(fetchMock, '/v1/admin/pricing', 'POST').length,
    setVersions: (next: ReturnType<typeof makeVersion>[]) => {
      versions = next;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function saveButton() {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Save new version' });
}

async function openDialogAndConfirm() {
  fireEvent.click(saveButton());
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Save pricing' });
  fireEvent.click(confirm);
  return { dialog, confirm };
}

/** Fill one field and leave the rest at the current values (or empty). */
function changeField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText<HTMLInputElement>(label), { target: { value } });
}

describe('loading and failure states', () => {
  it('shows the h1 and Loading while the read is pending, and calls the read once', async () => {
    const pending = deferred<Response>();
    let getCalls = 0;
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) {
        return Promise.resolve(jsonResponse({ admin: ADMIN }));
      }
      if (url.includes('/v1/admin/pricing')) {
        getCalls += 1;
        return pending.promise;
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Pricing' })).toBeTruthy();
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(document.querySelector('[data-screen="loading"]')).not.toBeNull();
    await vi.waitFor(() => {
      expect(getCalls).toBe(1);
    });
    expect(meCalls(fetchMock)).toHaveLength(1);
    expect(
      fetchMock.mock.calls.every((call) => !urlOf(call[0]).includes('/v1/platform/status')),
    ).toBe(true);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);

    await act(async () => {
      pending.resolve(jsonResponse({ versions: [oneVersion] }));
      await Promise.resolve();
    });

    expect(await screen.findByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(getCalls).toBe(1);
  });

  it('shows the load-failure text, not a half page, when a response does not match the contract', async () => {
    const stub = stubPricingApi([oneVersion], {
      get: () => jsonResponse({ versions: [{ id: 'not-a-uuid', basePlanPaise: 99900 }] }),
    });
    renderPage();

    expect(
      await screen.findByText('Could not reach PhirSe. Check your connection and try again.'),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Current pricing' })).toBeNull();
    expect(screen.queryByText('Earlier versions')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('[data-screen="failed"]')).not.toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(stub.meCalls()).toBe(1);
    expect(stub.pricingGetCalls()).toBe(1);
  });

  it('shows the failure text and Try again on a 500, and loads again on click', async () => {
    let getCalls = 0;
    const second = deferred<Response>();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) {
        return Promise.resolve(jsonResponse({ admin: ADMIN }));
      }
      if (url.includes('/v1/admin/pricing')) {
        getCalls += 1;
        return getCalls === 1 ? Promise.resolve(errorResponse('INTERNAL_ERROR', 500)) : second.promise;
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage();

    const retry = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(retry);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Trying again' }).disabled).toBe(true);

    await act(async () => {
      second.resolve(jsonResponse({ versions: [oneVersion] }));
      await Promise.resolve();
    });

    expect(await screen.findByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(getCalls).toBe(2);
  });

  it('shows the failure text on a network failure and loads again on retry', async () => {
    let getCalls = 0;
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) {
        return Promise.resolve(jsonResponse({ admin: ADMIN }));
      }
      if (url.includes('/v1/admin/pricing')) {
        getCalls += 1;
        return getCalls === 1
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(jsonResponse({ versions: [oneVersion] }));
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage();

    expect(
      await screen.findByText('Could not reach PhirSe. Check your connection and try again.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(getCalls).toBe(2);
  });

  it('a 401 on the read ends the session: sign-in screen with the ended note', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) {
        return Promise.resolve(jsonResponse({ admin: ADMIN }));
      }
      if (url.includes('/v1/admin/pricing')) {
        return Promise.resolve(errorResponse('UNAUTHENTICATED', 401));
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    expect(screen.getByText('Your session ended. Sign in again.')).toBeTruthy();
  });
});

describe('empty pricing state', () => {
  it('shows the empty panel, empty fields, no history and a disabled save button', async () => {
    const stub = stubPricingApi([]);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(
      screen.getByText(
        'No pricing yet. Save the first version below. The platform cannot go live until pricing is set.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Save first version' })).toBeTruthy();
    expect(screen.queryByText('Earlier versions')).toBeNull();
    for (const label of [
      'Base plan, rupees per month',
      'Pro plan, rupees per month',
      'Base plan OTP codes per month',
      'Pro plan OTP codes per month',
      'Extra OTP code, rupees',
      'WhatsApp marketing message, rupees',
    ]) {
      const input = screen.getByLabelText<HTMLInputElement>(label);
      expect(input.value).toBe('');
    }
    expect(saveButton().disabled).toBe(true);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(stub.pricingGetCalls()).toBe(1);
  });
});

describe('one version', () => {
  it('shows the current values, fills the fields, hides history and disables save', async () => {
    const stub = stubPricingApi([oneVersion]);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(screen.getByText('₹999.00')).toBeTruthy();
    expect(screen.getByText('₹1,999.00')).toBeTruthy();
    expect(screen.getByText('500')).toBeTruthy();
    expect(screen.getByText('2,000')).toBeTruthy();
    expect(screen.getByText('₹1.50')).toBeTruthy();
    expect(screen.getByText('₹0.80')).toBeTruthy();
    expect(screen.queryByText('Earlier versions')).toBeNull();

    expect(screen.getByLabelText<HTMLInputElement>('Base plan, rupees per month').value).toBe('999');
    expect(screen.getByLabelText<HTMLInputElement>('Pro plan, rupees per month').value).toBe('1999');
    expect(screen.getByLabelText<HTMLInputElement>('Base plan OTP codes per month').value).toBe('500');
    expect(screen.getByLabelText<HTMLInputElement>('Pro plan OTP codes per month').value).toBe('2000');
    expect(screen.getByLabelText<HTMLInputElement>('Extra OTP code, rupees').value).toBe('1.5');
    expect(screen.getByLabelText<HTMLInputElement>('WhatsApp marketing message, rupees').value).toBe('0.8');

    expect(saveButton().disabled).toBe(true);
    expect(stub.pricingGetCalls()).toBe(1);
  });
});

describe('three versions', () => {
  it('shows the newest as current and the other two in order, with UTC dates', async () => {
    const stub = stubPricingApi(threeVersions);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Earlier versions' })).toBeTruthy();
    expect(screen.getByText('₹999.00')).toBeTruthy(); // current is the newest
    expect(screen.getByText('2026-12-13')).toBeTruthy(); // 2026-12-13T23:30:00.000Z read as UTC
    expect(screen.getByText('2026-12-14')).toBeTruthy(); // 2026-12-14T00:30:00.000Z read as UTC
    expect(screen.getByText('₹1,099.50')).toBeTruthy(); // money cell, right-aligned, mono
    expect(screen.getByText('600')).toBeTruthy();
    expect(screen.getByText('2,500')).toBeTruthy();
    expect(screen.getByText('₹1,500.00')).toBeTruthy();
    expect(screen.getByText('3,000')).toBeTruthy();

    const dateCell = screen.getByText('2026-12-13');
    expect(dateCell.tagName).toBe('TD');
    const moneyCell = screen.getByText('₹1,099.50');
    expect(moneyCell.tagName).toBe('TD');
    expect(moneyCell.className).toContain('text-right');
    expect(moneyCell.className).toContain('font-mono');

    const headerCells = screen.getAllByRole('columnheader');
    expect(headerCells.map((cell) => cell.textContent)).toEqual([
      'Saved (UTC)',
      'Base plan',
      'Pro plan',
      'Base OTP codes',
      'Pro OTP codes',
      'Extra OTP code',
      'WhatsApp message',
    ]);
    for (const cell of headerCells) {
      expect(cell.getAttribute('scope')).toBe('col');
    }
    expect(stub.pricingGetCalls()).toBe(1);
  });
});

describe('saving a version', () => {
  it('opens the dialog, sends nothing until confirmed, then posts exactly the six keys', async () => {
    const stub = stubPricingApi([oneVersion]);
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    changeField('Base plan, rupees per month', '1099.5');
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Save new pricing?' })).toBeTruthy();
    expect(
      within(dialog).getByText(
        'This becomes the current pricing as soon as you confirm. Earlier versions stay in the list.',
      ),
    ).toBeTruthy();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(stub.pricingPosts()).toBe(0);
    expect(stub.pricingGetCalls()).toBe(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stub.pricingPosts()).toBe(0);

    fireEvent.click(saveButton());
    const dialog2 = await screen.findByRole('dialog');
    const confirm = within(dialog2).getByRole<HTMLButtonElement>('button', { name: 'Save pricing' });
    fireEvent.click(confirm);

    expect(within(dialog2).getByRole('button', { name: 'Saving' })).toBeTruthy();
    expect(confirm.disabled).toBe(true);
    expect(within(dialog2).getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    fireEvent.click(confirm);
    expect(stub.pricingPosts()).toBe(1);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(stub.postBodies[0]).toEqual({
      basePlanPaise: 109950,
      proPlanPaise: 199900,
      baseOtpQuota: 500,
      proOtpQuota: 2000,
      otpOveragePaise: 150,
      whatsappMarketingPaise: 80,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Saved. This is now the current pricing.');
    expect(stub.pricingGetCalls()).toBe(2);
    expect(await screen.findByText('₹1,099.50')).toBeTruthy();
    expect(screen.getByText('₹999.00')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Earlier versions' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Base plan, rupees per month').value).toBe('1099.5');
  });

  it('shows the busy state while the post is pending and sends nothing on a second click', async () => {
    const pendingResponse = deferred<Response>();
    const stub = stubPricingApi([oneVersion], {
      post: () => pendingResponse.promise,
    });
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    changeField('Base plan, rupees per month', '1099.5');
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Save pricing' });
    fireEvent.click(confirm);

    expect(await within(dialog).findByRole('button', { name: 'Saving' })).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    expect(screen.getAllByRole<HTMLButtonElement>('button', { name: 'Saving' })[0]?.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Saving' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(stub.pricingPosts()).toBe(1);
    expect(stub.postBodies[0]).toEqual({
      basePlanPaise: 109950,
      proPlanPaise: 199900,
      baseOtpQuota: 500,
      proOtpQuota: 2000,
      otpOveragePaise: 150,
      whatsappMarketingPaise: 80,
    });

    const newVersion = makeVersion({ basePlanPaise: 109950 }, { id: '123e4567-e89b-42d3-a456-42661417400e' });
    await act(async () => {
      stub.setVersions([newVersion, oneVersion]);
      pendingResponse.resolve(jsonResponse(newVersion, 201));
      await Promise.resolve();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Saved. This is now the current pricing.');
    expect(stub.pricingGetCalls()).toBe(2);
  });

  it('saves the first version with exactly the six numbers', async () => {
    const stub = stubPricingApi([]);
    renderPage();

    await screen.findByRole('heading', { name: 'Save first version' });
    changeField('Base plan, rupees per month', '999');
    changeField('Pro plan, rupees per month', '1999');
    changeField('Base plan OTP codes per month', '500');
    changeField('Pro plan OTP codes per month', '2000');
    changeField('Extra OTP code, rupees', '1.50');
    changeField('WhatsApp marketing message, rupees', '0.80');
    expect(saveButton().disabled).toBe(false);

    await openDialogAndConfirm();

    expect(stub.pricingPosts()).toBe(1);
    expect(stub.postBodies[0]).toEqual({
      basePlanPaise: 99900,
      proPlanPaise: 199900,
      baseOtpQuota: 500,
      proOtpQuota: 2000,
      otpOveragePaise: 150,
      whatsappMarketingPaise: 80,
    });
  });

  it('keeps the button disabled until all six fields are filled and valid', async () => {
    stubPricingApi([]);
    renderPage();

    await screen.findByRole('heading', { name: 'Save first version' });
    changeField('Base plan, rupees per month', '999');
    changeField('Pro plan, rupees per month', '1999');
    expect(saveButton().disabled).toBe(true);

    changeField('Base plan OTP codes per month', '500');
    changeField('Pro plan OTP codes per month', '2000');
    changeField('Extra OTP code, rupees', '1.50');
    expect(saveButton().disabled).toBe(true);

    changeField('WhatsApp marketing message, rupees', '0.80');
    expect(saveButton().disabled).toBe(false);

    changeField('WhatsApp marketing message, rupees', '');
    expect(saveButton().disabled).toBe(true);
  });

  it.each([
    ['19.99', 'Base plan, rupees per month', 'basePlan', 1999],
    ['4.35', 'Extra OTP code, rupees', 'otpOverage', 435],
    ['0.07', 'Extra OTP code, rupees', 'otpOverage', 7],
    [' 12 ', 'Base plan, rupees per month', 'basePlan', 1200],
  ])('rounds the float trap "%s" to the exact paise', async (value, label, key, paise) => {
    const stub = stubPricingApi([oneVersion]);
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    changeField('Base plan, rupees per month', '999');
    changeField('Pro plan, rupees per month', '1999');
    changeField('Base plan OTP codes per month', '500');
    changeField('Pro plan OTP codes per month', '2000');
    changeField('Extra OTP code, rupees', '1.5');
    changeField('WhatsApp marketing message, rupees', '0.8');
    changeField(label, value);
    expect(saveButton().disabled).toBe(false);

    await openDialogAndConfirm();

    expect(stub.pricingPosts()).toBe(1);
    const expected = {
      basePlanPaise: key === 'basePlan' ? paise : 99900,
      proPlanPaise: 199900,
      baseOtpQuota: 500,
      proOtpQuota: 2000,
      otpOveragePaise: key === 'otpOverage' ? paise : 150,
      whatsappMarketingPaise: 80,
    };
    expect(stub.postBodies[0]).toEqual(expected);
  });
});

describe('client-side rejection', () => {
  it.each([
    ['0', 'Base plan, rupees per month'],
    ['0.00', 'Base plan, rupees per month'],
    ['-1', 'Base plan, rupees per month'],
    ['1.005', 'Base plan, rupees per month'],
    ['abc', 'Base plan, rupees per month'],
    ['1e3', 'Base plan, rupees per month'],
    ['1,000', 'Base plan, rupees per month'],
    ['₹5', 'Base plan, rupees per month'],
    ['0', 'Base plan OTP codes per month'],
    ['1.5', 'Base plan OTP codes per month'],
    ['-3', 'Base plan OTP codes per month'],
    ['2000000001', 'Base plan OTP codes per month'],
    ['99999999999999999999', 'Base plan OTP codes per month'],
    ['20000001', 'Base plan, rupees per month'],
  ])('rejects "%s" in "%s": nothing is sent and the error shows', async (value, label) => {
    const stub = stubPricingApi([oneVersion]);
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    changeField(label, value);
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());

    expect(stub.pricingPosts()).toBe(0);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Check the fields and try again.');
    expect(document.querySelector('form')?.getAttribute('aria-describedby')).toBe('pricing-error');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(label).value).toBe(value);
  });

  it('disables the button while any field is empty', async () => {
    stubPricingApi([oneVersion]);
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    expect(saveButton().disabled).toBe(true); // nothing differs
    changeField('Base plan, rupees per month', '1099.5');
    expect(saveButton().disabled).toBe(false);
    changeField('Base plan, rupees per month', '');
    expect(saveButton().disabled).toBe(true);
  });
});

describe('save failures', () => {
  it.each([
    ['a 400 VALIDATION_ERROR', () => errorResponse('VALIDATION_ERROR', 400), 'Check the fields and try again.'],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'Could not reach PhirSe. Check your connection and try again.'],
    ['a 502 with an HTML body', () => new Response('proxy error', { status: 502 }), 'Could not reach PhirSe. Check your connection and try again.'],
    ['an unknown code', () => errorResponse('SOME_UNEXPECTED', 500), 'Something went wrong. Try again.'],
  ])('%s shows its text, closes the dialog and keeps what was typed', async (_name, post, message) => {
    const stub = stubPricingApi([oneVersion], { post: () => Promise.resolve().then(() => post()) });
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    changeField('Base plan, rupees per month', '1099.5');
    await openDialogAndConfirm();

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', message);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Base plan, rupees per month').value).toBe('1099.5');
    expect(screen.getByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(screen.getByText('₹999.00')).toBeTruthy();
    expect(saveButton().disabled).toBe(false);
    expect(stub.pricingGetCalls()).toBe(1);
    expect(stub.pricingPosts()).toBe(1);
  });

  it('a 401 on the save shows the sign-in screen with the ended note', async () => {
    stubPricingApi([oneVersion], {
      post: () => errorResponse('UNAUTHENTICATED', 401),
    });
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    changeField('Base plan, rupees per month', '1099.5');
    await openDialogAndConfirm();

    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    expect(screen.getByText('Your session ended. Sign in again.')).toBeTruthy();
  });
});

describe('navigation', () => {
  it('renders sidebar and top-menu links for both tabs with aria-current following the route', async () => {
    const stub = stubPricingApi([oneVersion]);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Launch gate' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Pricing' })).toHaveLength(2);
    for (const link of screen.getAllByRole('link', { name: 'Pricing' })) {
      expect(link.getAttribute('aria-current')).toBe('page');
    }
    for (const link of screen.getAllByRole('link', { name: 'Launch gate' })) {
      expect(link.getAttribute('aria-current')).toBeNull();
    }
    expect(stub.pricingGetCalls()).toBe(1);
  });

  it('on /admin only the Launch gate link is current', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) {
        return Promise.resolve(jsonResponse({ admin: ADMIN }));
      }
      if (url.includes('/v1/admin/platform/config')) {
        return Promise.resolve(jsonResponse({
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
        }));
      }
      if (url.includes('/v1/admin/overview')) {
        return Promise.resolve(jsonResponse({
          isPlatformLive: false,
          readiness: { pricingConfigured: false, secretsConfigured: [] },
          kpis: { activeTenants: 0, suspendedTenants: 0, players: 0, gameSessionsCompleted: 0, vouchersIssued: 0, vouchersRedeemed: 0, otpVerifiedLast30Days: 0 },
        }));
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage('/admin');

    expect(await screen.findByRole('heading', { name: 'Launch gate' })).toBeTruthy();
    for (const link of screen.getAllByRole('link', { name: 'Launch gate' })) {
      expect(link.getAttribute('aria-current')).toBe('page');
    }
    for (const link of screen.getAllByRole('link', { name: 'Pricing' })) {
      expect(link.getAttribute('aria-current')).toBeNull();
    }
  });

  it('clicking Pricing from the Launch gate shows the Pricing page without a reload', async () => {
    const stub = stubPricingApi([oneVersion], {
      me: () => jsonResponse({ admin: ADMIN }),
    });
    // the Launch gate page needs config and overview as well
    const baseFetch = stub.fetchMock.getMockImplementation();
    stub.fetchMock.mockImplementation((input, init) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/platform/config') || url.includes('/v1/admin/overview')) {
        if (url.includes('/v1/admin/platform/config')) {
          return Promise.resolve(jsonResponse({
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
          }));
        }
        return Promise.resolve(jsonResponse({
          isPlatformLive: false,
          readiness: { pricingConfigured: false, secretsConfigured: [] },
          kpis: { activeTenants: 0, suspendedTenants: 0, players: 0, gameSessionsCompleted: 0, vouchersIssued: 0, vouchersRedeemed: 0, otpVerifiedLast30Days: 0 },
        }));
      }
      if (url.includes('/v1/admin/auth/me') || url.includes('/v1/admin/pricing')) {
        return baseFetch ? baseFetch(input, init) : Promise.reject(new Error(`unexpected request: ${url}`));
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    renderPage('/admin');

    expect(await screen.findByRole('heading', { name: 'Launch gate' })).toBeTruthy();
    expect(baseFetch ? stub.meCalls() : 0).toBe(1);
    expect(stub.pricingGetCalls()).toBe(0);

    fireEvent.click(screen.getAllByRole('link', { name: 'Pricing' })[0] as HTMLElement);

    expect(await screen.findByRole('heading', { name: 'Pricing' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Current pricing' })).toBeTruthy();
    expect(stub.meCalls()).toBe(1);
    expect(stub.pricingGetCalls()).toBe(1);
    // the Launch gate page is gone
    expect(screen.queryByRole('heading', { name: 'Launch gate' })).toBeNull();
  });
});

describe('guard and isolation', () => {
  it('redirects a signed-out /admin/pricing to sign-in and calls only me', async () => {
    const stub = stubPricingApi([oneVersion], {
      me: () => errorResponse('UNAUTHENTICATED', 401),
    });
    renderPage('/admin/pricing');

    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    expect(stub.meCalls()).toBe(1);
    expect(stub.pricingGetCalls()).toBe(0);
    expect(stub.pricingPosts()).toBe(0);
  });

  it('never calls /v1/platform/status from the Pricing page', async () => {
    const stub = stubPricingApi([oneVersion]);
    renderPage();

    await screen.findByRole('heading', { name: 'Current pricing' });
    expect(
      stub.fetchMock.mock.calls.every((call) => !urlOf(call[0]).includes('/v1/platform/status')),
    ).toBe(true);
  });
});

describe('source scan', () => {
  it('renders nothing from the server as markup', async () => {
    const stub = stubPricingApi([
      makeVersion(),
    ], {
      get: () => jsonResponse({
        versions: [
          { id: 'not-a-uuid', configuredByAdminId: ADMIN.id, activeFrom: '2026-12-13T00:00:00.000Z', ...VALID_VALUES },
        ],
      }),
    });
    renderPage();

    expect(
      await screen.findByText('Could not reach PhirSe. Check your connection and try again.'),
    ).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(stub.pricingGetCalls()).toBe(1);
  });
});
