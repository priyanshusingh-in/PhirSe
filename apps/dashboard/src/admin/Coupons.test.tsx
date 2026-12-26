import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };

function makeCoupon(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: '123e4567-e89b-42d3-a456-426614174001',
    code: 'CHAI10',
    percentOff: 10,
    startsOn: null,
    expiresOn: '2027-03-31',
    maxUses: 100,
    usedCount: 3,
    reservedCount: 1,
    isActive: true,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A stateful coupons API. `respond` can answer a write with an error or hold it. */
function stubApi(initial: ReturnType<typeof makeCoupon>[], respond?: (method: string, url: string, body: unknown) => Response | Promise<Response> | undefined) {
  let coupons = initial;
  const writes: { method: string; url: string; body: unknown }[] = [];
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/v1/admin/auth/me')) return Promise.resolve(jsonResponse({ admin: ADMIN }));
    if (url.endsWith('/v1/admin/coupons') && method === 'GET') return Promise.resolve(jsonResponse({ coupons }));
    if (url.includes('/v1/admin/coupons')) {
      const body = init?.body === undefined ? undefined : (JSON.parse(init.body as string) as unknown);
      writes.push({ method, url, body });
      const custom = respond?.(method, url, body);
      if (custom !== undefined) return Promise.resolve(custom);
      if (method === 'POST') {
        const created = makeCoupon({ ...(body as object), id: '123e4567-e89b-42d3-a456-426614174009', usedCount: 0 });
        coupons = [created, ...coupons];
        return Promise.resolve(jsonResponse(created, 201));
      }
      coupons = coupons.map((coupon) => (url.endsWith(coupon.id) ? { ...coupon, isActive: false } : coupon));
      return Promise.resolve(jsonResponse(coupons.find((coupon) => url.endsWith(coupon.id))));
    }
    return Promise.reject(new Error(`unexpected request: ${method} ${url}`));
  });
  return { fetchMock, writes };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/coupons']}>
      <App />
    </MemoryRouter>,
  );
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function createButton() {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Create coupon' });
}

function fillValidForm() {
  fill('Code', 'chai10');
  fill('Percent off (1 to 100)', '20');
  fill('Expiry date', '2027-03-31');
  fill('Total uses allowed', '100');
}

describe('Coupons', () => {
  it('lists each coupon with its uses and whether it is on', async () => {
    stubApi([makeCoupon(), makeCoupon({ id: '123e4567-e89b-42d3-a456-426614174002', code: 'OLD5', isActive: false, usedCount: 0 })]);
    renderPage();

    const chai = await screen.findByRole('listitem', { name: 'CHAI10' });
    expect(within(chai).getByText('Used 3 of 100. Reserved 1 until paid.')).toBeTruthy();
    expect(within(chai).getByText('Active')).toBeTruthy();
    expect(within(chai).getByText('10% off · no start date · expires 31 March 2027')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: 'OLD5' })).getByText('Switched off')).toBeTruthy();
  });

  it('sends a new coupon in capitals, with an empty start date as null, and clears the form', async () => {
    const { writes } = stubApi([]);
    renderPage();
    await screen.findByText('No coupons yet.');

    fillValidForm();
    fireEvent.click(createButton());

    expect(await screen.findByText('Coupon CHAI10 is saved.')).toBeTruthy();
    expect(writes).toEqual([
      {
        method: 'POST',
        url: '/v1/admin/coupons',
        body: { code: 'CHAI10', percentOff: 20, startsOn: null, expiresOn: '2027-03-31', maxUses: 100 },
      },
    ]);
    expect((screen.getByLabelText<HTMLInputElement>('Code')).value).toBe('');
  });

  it('refuses a percent off outside 1 to 100 without calling the API', async () => {
    const { writes } = stubApi([]);
    renderPage();
    await screen.findByText('No coupons yet.');

    fillValidForm();
    fill('Percent off (1 to 100)', '0');
    fireEvent.click(createButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Percent off is a whole number from 1 to 100.');
    expect(writes).toEqual([]);
  });

  it('refuses a start date after the expiry date', async () => {
    const { writes } = stubApi([]);
    renderPage();
    await screen.findByText('No coupons yet.');

    fillValidForm();
    fill('Start date (optional)', '2027-04-01');
    fireEvent.click(createButton());

    expect((await screen.findByRole('alert')).textContent).toBe('The start date must be on or before the expiry date.');
    expect(writes).toEqual([]);
  });

  it('refuses zero max uses', async () => {
    const { writes } = stubApi([]);
    renderPage();
    await screen.findByText('No coupons yet.');

    fillValidForm();
    fill('Total uses allowed', '0');
    fireEvent.click(createButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Max uses is a whole number from 1 to 1,000,000.');
    expect(writes).toEqual([]);
  });

  it('says a code already in use is taken', async () => {
    stubApi([makeCoupon()], (method) => (method === 'POST' ? jsonResponse({ code: 'CONFLICT', message: 'x' }, 409) : undefined));
    renderPage();
    await screen.findByRole('listitem', { name: 'CHAI10' });

    fillValidForm();
    fireEvent.click(createButton());

    expect((await screen.findByRole('alert')).textContent).toBe('That code is already in use. Choose another code.');
  });

  it('switches a coupon off after a confirmation, and shows it as switched off', async () => {
    const { writes } = stubApi([makeCoupon()]);
    renderPage();
    const chai = await screen.findByRole('listitem', { name: 'CHAI10' });

    fireEvent.click(within(chai).getByRole('button', { name: 'Switch off' }));
    fireEvent.click(within(chai).getByRole('button', { name: 'Yes, switch off' }));

    await vi.waitFor(() => {
      expect(within(screen.getByRole('listitem', { name: 'CHAI10' })).getByText('Switched off')).toBeTruthy();
    });
    expect(writes).toEqual([
      {
        method: 'PATCH',
        url: '/v1/admin/coupons/123e4567-e89b-42d3-a456-426614174001',
        body: { isActive: false },
      },
    ]);
  });

  it('locks the form and the switch-off controls while a request runs', async () => {
    let finish: () => void = () => {};
    stubApi([makeCoupon()], (method) => {
      if (method === 'POST') {
        return new Promise<Response>((resolve) => {
          finish = () => { resolve(jsonResponse(makeCoupon({ code: 'NEW10' }), 201)); };
        });
      }
      return undefined;
    });
    renderPage();
    const chai = await screen.findByRole('listitem', { name: 'CHAI10' });

    fillValidForm();
    fireEvent.click(createButton());

    await vi.waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Code').disabled).toBe(true);
    });
    expect(within(chai).getByRole<HTMLButtonElement>('button', { name: 'Switch off' }).disabled).toBe(true);
    act(() => {
      finish();
    });
    await screen.findByText('Coupon NEW10 is saved.');
  });
});
