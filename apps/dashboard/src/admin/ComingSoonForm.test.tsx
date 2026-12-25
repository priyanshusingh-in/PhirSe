import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AdminPlatformConfig } from '@phirse/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ComingSoonForm } from './ComingSoonForm';
import { AdminSessionProvider } from './session';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };

const config: AdminPlatformConfig = {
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

type PatchHandler = (body: Record<string, unknown>) => Response | Promise<Response>;

/** Stub fetch: `me` is signed in; `patch` answers PATCH /v1/admin/platform/config; anything else fails the call. */
function stubApi(patch: PatchHandler = () => jsonResponse(config)) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    if (url.includes('/v1/admin/auth/me')) {
      return Promise.resolve(jsonResponse({ admin: ADMIN }));
    }
    if (url.includes('/v1/admin/platform/config') && init?.method === 'PATCH') {
      const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      return Promise.resolve(patch(body));
    }
    return Promise.reject(new Error(`unexpected request: ${url} ${init?.method ?? 'GET'}`));
  });
  return fetchMock;
}

function bodyText(body: BodyInit | null | undefined): string {
  return typeof body === 'string' ? body : '';
}

function patchBodies(fetchMock: ReturnType<typeof stubApi>): Array<Record<string, unknown>> {
  return fetchMock.mock.calls
    .filter((call) => urlOf(call[0]).includes('/v1/admin/platform/config') && call[1]?.method === 'PATCH')
    .map((call) => JSON.parse(bodyText(call[1]?.body)) as Record<string, unknown>);
}

function renderForm(onSaved: () => void = () => {}) {
  return render(
    <AdminSessionProvider>
      <ComingSoonForm config={config} onSaved={onSaved} />
    </AdminSessionProvider>,
  );
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: /Save text|Saving/ });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ComingSoonForm', () => {
  it('fills the five fields from the saved config and disables Save text', async () => {
    stubApi();
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });
    expect(screen.getByLabelText<HTMLInputElement>('Player headline').value).toBe('Launching shortly');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Player text').value).toBe('Come back soon to play.');
    expect(screen.getByLabelText<HTMLInputElement>('Partner headline').value).toBe(
      'Partner portal launching soon',
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>('Partner text').value).toBe(
      'We are getting ready for cafes.',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Support email').value).toBe('support@phirse.in');
    expect(saveButton().disabled).toBe(true);
  });

  it('sends only the changed field, trimmed, then shows Saved. and calls onSaved', async () => {
    const onSaved = vi.fn();
    const fetchMock = stubApi(() => jsonResponse({ ...config, playerComingSoonHeadline: 'Opening soon' }));
    renderForm(onSaved);
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', '  Opening soon  ');
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());

    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(onSaved).toHaveBeenCalledTimes(1);
    const bodies = patchBodies(fetchMock);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({ playerComingSoonHeadline: 'Opening soon' });
  });

  it('keeps Saved. when the reloaded config arrives after the save', async () => {
    stubApi(() => jsonResponse({ ...config, playerComingSoonHeadline: 'Opening soon' }));
    const { rerender } = renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });
    fill('Player headline', 'Opening soon');
    fireEvent.click(saveButton());
    expect(await screen.findByText('Saved.')).toBeTruthy();

    rerender(
      <AdminSessionProvider>
        <ComingSoonForm config={{ ...config, playerComingSoonHeadline: 'Opening soon' }} onSaved={() => {}} />
      </AdminSessionProvider>,
    );
    expect(screen.getByText('Saved.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Player headline').value).toBe('Opening soon');
  });

  it('sends all five keys when all five fields changed, and never isPlatformLive', async () => {
    const fetchMock = stubApi();
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', 'H1');
    fill('Player text', 'T1');
    fill('Partner headline', 'H2');
    fill('Partner text', 'T2');
    fill('Support email', 'hello@example.com');
    fireEvent.click(saveButton());

    await act(async () => {
      await Promise.resolve();
    });
    const bodies = patchBodies(fetchMock);
    expect(bodies).toHaveLength(1);
    expect(Object.keys(bodies[0] ?? {}).sort()).toEqual([
      'partnerComingSoonHeadline',
      'partnerComingSoonSubtext',
      'playerComingSoonHeadline',
      'playerComingSoonSubtext',
      'supportEmail',
    ]);
    expect('isPlatformLive' in (bodies[0] ?? {})).toBe(false);
  });

  it('disables Save text again when a field is changed back', async () => {
    stubApi();
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', 'Something else');
    expect(saveButton().disabled).toBe(false);
    fill('Player headline', 'Launching shortly');
    expect(saveButton().disabled).toBe(true);
  });

  it('sends nothing and shows the validation text for a cleared headline', async () => {
    const fetchMock = stubApi();
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', '   ');
    fireEvent.click(saveButton());

    expect(screen.getByRole('alert').textContent).toBe('Check the fields and try again.');
    expect(patchBodies(fetchMock)).toHaveLength(0);
    const field = screen.getByLabelText('Player headline');
    expect(field.getAttribute('aria-describedby')).toBe('coming-soon-error');
  });

  it.each([
    ['an 81-character headline', () => { fill('Player headline', 'x'.repeat(81)); }],
    ['a 241-character text', () => { fill('Player text', 'x'.repeat(241)); }],
    ['an invalid email', () => { fill('Support email', 'not-an-email'); }],
  ])('sends nothing and shows the validation text for %s', async (_name, mutate) => {
    const fetchMock = stubApi();
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    mutate();
    fireEvent.click(saveButton());

    expect(screen.getByRole('alert').textContent).toBe('Check the fields and try again.');
    expect(patchBodies(fetchMock)).toHaveLength(0);
  });

  it('shows the validation text when the server answers 400 VALIDATION_ERROR', async () => {
    stubApi(() => jsonResponse({ code: 'VALIDATION_ERROR', message: 'bad' }, 400));
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', 'Opening soon');
    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Check the fields and try again.');
  });

  it('shows the network text on a failed request and keeps what was typed', async () => {
    stubApi(() => Promise.reject(new TypeError('Failed to fetch')));
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', 'Opening soon');
    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not reach PhirSe. Check your connection and try again.',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Player headline').value).toBe('Opening soon');
  });

  it('disables the button with the busy text while saving and sends no second request', async () => {
    let resolvePatch: (response: Response) => void = () => {};
    const fetchMock = stubApi(
      () =>
        new Promise<Response>((resolve) => {
          resolvePatch = resolve;
        }),
    );
    renderForm();
    await screen.findByRole('heading', { name: 'Coming Soon text' });

    fill('Player headline', 'Opening soon');
    fireEvent.click(saveButton());

    const busy = saveButton();
    expect(busy.disabled).toBe(true);
    expect(busy.textContent).toBe('Saving');
    fireEvent.click(busy);

    await act(async () => {
      resolvePatch(jsonResponse(config));
      await Promise.resolve();
    });
    expect(patchBodies(fetchMock)).toHaveLength(1);
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });
});
