import { fireEvent, render, screen } from '@testing-library/react';
import type { OwnerCafe } from '@phirse/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CafeSettings } from './CafeSettings';
import { OwnerContext } from './api';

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

/** A new cafe: email not confirmed, no plan, no game, no staff PIN. */
const NEW_CAFE = {
  slug: 'chai-corner',
  name: 'Chai Corner',
  ownerEmail: 'owner@test.in',
  emailVerified: false,
  status: 'ACTIVE',
  plan: { state: 'UNPAID', paidUntil: null },
  accent: '#c2410c',
  language: 'en',
  flavour: 'hindi',
  hasStaffPin: false,
  cityId: null,
  area: null,
  address: null,
  imagePath: null,
  isListed: true,
} as OwnerCafe;

function stubApi(resend: () => Response) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/v1/owner/games')) return Promise.resolve(jsonResponse({ games: [] }));
    if (url.endsWith('/v1/owner/auth/resend-verification') && method === 'POST') return Promise.resolve(resend());
    return Promise.resolve(jsonResponse({ code: 'NOT_FOUND', message: 'no' }, 404));
  });
  return fetchMock;
}

function renderSettings() {
  return render(
    <OwnerContext.Provider value={{ cafe: NEW_CAFE, setCafe: vi.fn() }}>
      <CafeSettings />
    </OwnerContext.Provider>,
  );
}

describe('Your cafe checklist', () => {
  it('lists what a new cafe still lacks before players can play', async () => {
    stubApi(() => jsonResponse({ ok: true }));
    renderSettings();

    expect(await screen.findByText('To do: Confirm your email')).toBeTruthy();
    expect(screen.getByText('To do: Pay for your plan')).toBeTruthy();
    expect(screen.getByText('To do: Turn on a game with a reward')).toBeTruthy();
    expect(screen.getByText('To do: Set a staff PIN')).toBeTruthy();
  });

  it('sends the confirmation link again from the unconfirmed banner', async () => {
    const fetchMock = stubApi(() => jsonResponse({ ok: true }));
    renderSettings();

    fireEvent.click(screen.getByRole('button', { name: 'Send the link again' }));

    expect(await screen.findByText('We sent the link again.')).toBeTruthy();
    const posted = fetchMock.mock.calls.filter((call) => urlOf(call[0]).endsWith('/v1/owner/auth/resend-verification'));
    expect(posted).toHaveLength(1);
  });
});
