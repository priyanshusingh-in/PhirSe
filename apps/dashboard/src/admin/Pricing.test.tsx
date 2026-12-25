import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };

function makeVersion(planPaise: number, id: string, activeFrom = '2026-12-13T12:00:00.000Z') {
  return { id, planPaise, configuredByAdminId: ADMIN.id, activeFrom };
}

const CURRENT = makeVersion(49900, '123e4567-e89b-42d3-a456-426614174001');
const EARLIER = makeVersion(0, '123e4567-e89b-42d3-a456-426614174002', '2026-12-10T08:30:00.000Z');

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

/** Stub fetch. Every request is answered; any other request fails the test. */
function stubApi(
  initial: ReturnType<typeof makeVersion>[],
  post: (body: { planPaise: number }) => Response = (body) => jsonResponse(makeVersion(body.planPaise, '123e4567-e89b-42d3-a456-426614174009'), 201),
) {
  let versions = initial;
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/v1/admin/auth/me')) return Promise.resolve(jsonResponse({ admin: ADMIN }));
    if (url.includes('/v1/admin/pricing') && method === 'GET') return Promise.resolve(jsonResponse({ versions }));
    if (url.includes('/v1/admin/pricing') && method === 'POST') {
      const body = JSON.parse(init?.body as string) as { planPaise: number };
      const response = post(body);
      if (response.ok) {
        versions = [makeVersion(body.planPaise, '123e4567-e89b-42d3-a456-426614174009'), ...versions];
      }
      return Promise.resolve(response);
    }
    return Promise.reject(new Error(`unexpected request: ${method} ${url}`));
  });
  return fetchMock;
}

function postBodies(fetchMock: ReturnType<typeof stubApi>) {
  return fetchMock.mock.calls
    .filter((call) => urlOf(call[0]).includes('/v1/admin/pricing') && call[1]?.method === 'POST')
    .map((call) => JSON.parse(call[1]?.body as string) as unknown);
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/pricing']}>
      <App />
    </MemoryRouter>,
  );
}

function priceField() {
  return screen.getByLabelText<HTMLInputElement>('Monthly plan price, rupees');
}

function saveButton() {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Save new price' });
}

async function saveAndConfirm(value: string) {
  fireEvent.change(priceField(), { target: { value } });
  fireEvent.click(saveButton());
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save price' }));
}

describe('Pricing', () => {
  it('shows the current price and the price history, with 0 as Free', async () => {
    stubApi([CURRENT, EARLIER]);
    renderPage();

    const current = await screen.findByRole('region', { name: 'Monthly plan price' });
    expect(within(current).getByText('₹499.00')).toBeTruthy();
    expect(screen.getByText('Current')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Free' })).toBeTruthy();
    expect(priceField().value).toBe('499');
  });

  it('accepts zero, so a free plan can be saved', async () => {
    const fetchMock = stubApi([CURRENT]);
    renderPage();
    await screen.findByRole('region', { name: 'Monthly plan price' });

    fireEvent.change(priceField(), { target: { value: '0' } });
    expect(screen.getByText('0 makes the plan free. Cafes pay nothing for the month.')).toBeTruthy();
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save price' }));

    await screen.findByText('Saved. This is now the current price.');
    expect(postBodies(fetchMock)).toEqual([{ planPaise: 0 }]);
  });

  it('saves rupees as whole paise, with decimals', async () => {
    const fetchMock = stubApi([CURRENT]);
    renderPage();
    await screen.findByRole('region', { name: 'Monthly plan price' });

    await saveAndConfirm('19.99');

    await screen.findByText('Saved. This is now the current price.');
    expect(postBodies(fetchMock)).toEqual([{ planPaise: 1999 }]);
  });

  it('refuses text that is not an amount, and sends nothing', async () => {
    const fetchMock = stubApi([CURRENT]);
    renderPage();
    await screen.findByRole('region', { name: 'Monthly plan price' });

    fireEvent.change(priceField(), { target: { value: 'abc' } });
    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter the price in rupees, for example 499 or 0 for a free plan.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(postBodies(fetchMock)).toEqual([]);
  });

  it('does not save when the price is unchanged', async () => {
    stubApi([CURRENT]);
    renderPage();
    await screen.findByRole('region', { name: 'Monthly plan price' });

    expect(saveButton().disabled).toBe(true);
    fireEvent.change(priceField(), { target: { value: '499.00' } });
    expect(saveButton().disabled).toBe(true);
  });

  it('shows the API failure in plain words and keeps the typed price', async () => {
    stubApi([CURRENT], () => jsonResponse({ code: 'INTERNAL_ERROR', message: 'boom' }, 500));
    renderPage();
    await screen.findByRole('region', { name: 'Monthly plan price' });

    await saveAndConfirm('250');

    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.');
    expect(priceField().value).toBe('250');
  });

  it('locks the save button while a save runs', async () => {
    let finish: () => void = () => {};
    const fetchMock = stubApi([CURRENT]);
    fetchMock.mockImplementation((input, init) => {
      const url = urlOf(input);
      if (url.includes('/v1/admin/auth/me')) return Promise.resolve(jsonResponse({ admin: ADMIN }));
      if (url.includes('/v1/admin/pricing') && (init?.method ?? 'GET') === 'GET') {
        return Promise.resolve(jsonResponse({ versions: [CURRENT] }));
      }
      return new Promise((resolve) => {
        finish = () => { resolve(jsonResponse({}, 500)); };
      });
    });
    renderPage();
    await screen.findByRole('region', { name: 'Monthly plan price' });

    await saveAndConfirm('300');
    await vi.waitFor(() => {
      const busyButtons = screen.getAllByRole<HTMLButtonElement>('button', { name: 'Saving' });
      expect(busyButtons.length).toBeGreaterThan(0);
      for (const button of busyButtons) expect(button.disabled).toBe(true);
    });
    act(() => {
      finish();
    });
    await screen.findByRole('alert');
    expect(saveButton().disabled).toBe(false);
  });
});
