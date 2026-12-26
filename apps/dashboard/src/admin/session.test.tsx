import { fireEvent, render, screen } from '@testing-library/react';
import { adminMeResponseSchema } from '@phirse/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminSessionProvider, useAdminRequest, useAdminSession } from './session';

const adminMeBody = {
  admin: { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' },
};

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

function stubFetch(impl: (url: string) => Response) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input) => Promise.resolve(impl(urlOf(input))));
  return fetchMock;
}

function textOf(testId: string): string {
  return screen.getByTestId(testId).textContent;
}

function Probe() {
  const { state, check, signOut } = useAdminSession();
  return (
    <div>
      <p data-testid="kind">{state.kind}</p>
      {state.kind === 'signed-in' && <p data-testid="email">{state.admin.email}</p>}
      {state.kind === 'signed-out' && <p data-testid="ended">{String(state.ended)}</p>}
      <button
        onClick={() => {
          void check();
        }}
        type="button"
      >
        retry
      </button>
      <button
        onClick={() => {
          signOut().catch(() => {
            // the assertion on the state below is what matters
          });
        }}
        type="button"
      >
        sign-out
      </button>
    </div>
  );
}

function EndedProbe() {
  const { state } = useAdminSession();
  const request = useAdminRequest();
  return (
    <div>
      <p data-testid="kind">{state.kind}</p>
      {state.kind === 'signed-out' && <p data-testid="ended">{String(state.ended)}</p>}
      <button
        onClick={() => {
          request('/auth/me', {}, adminMeResponseSchema).catch(() => {
            // expected
          });
        }}
        type="button"
      >
        call-admin
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <AdminSessionProvider>
      <Probe />
    </AdminSessionProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AdminSessionProvider', () => {
  it('calls /auth/me exactly once and shows the signed-in admin', async () => {
    const fetchMock = stubFetch((url) => {
      expect(url).toContain('/v1/admin/auth/me');
      return jsonResponse(adminMeBody);
    });

    renderProbe();

    await screen.findByTestId('email');
    expect(textOf('email')).toBe('admin@example.com');
    expect(textOf('kind')).toBe('signed-in');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('becomes signed-out on 401 UNAUTHENTICATED', async () => {
    stubFetch(() => errorResponse('UNAUTHENTICATED', 401));

    renderProbe();

    await screen.findByTestId('kind');
    expect(textOf('kind')).toBe('signed-out');
    expect(textOf('ended')).toBe('false');
  });

  it('shows unavailable on a network failure and "Try again" calls me again and recovers', async () => {
    const responses: Array<'fail' | 'ok'> = ['fail', 'ok'];
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(() => {
      const next = responses.shift();
      if (next === 'fail') return Promise.reject(new TypeError('Failed to fetch'));
      if (next === 'ok') return Promise.resolve(jsonResponse(adminMeBody));
      return Promise.reject(new Error('unexpected extra call'));
    });

    renderProbe();

    await screen.findByTestId('kind');
    expect(textOf('kind')).toBe('unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    await screen.findByTestId('email');
    expect(textOf('email')).toBe('admin@example.com');
    expect(textOf('kind')).toBe('signed-in');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('signOut posts /auth/logout once and becomes signed-out', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/v1/admin/auth/logout')) return jsonResponse({ ok: true });
      return jsonResponse(adminMeBody);
    });

    renderProbe();

    await screen.findByTestId('kind');
    expect(textOf('kind')).toBe('signed-in');
    fireEvent.click(screen.getByRole('button', { name: 'sign-out' }));
    await vi.waitFor(() => {
      expect(textOf('kind')).toBe('signed-out');
    });
    const logoutCall = fetchMock.mock.calls.find((call) =>
      urlOf(call[0]).includes('/v1/admin/auth/logout'),
    );
    expect(logoutCall?.[1]?.method).toBe('POST');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stays signed in when logout fails with a network error', async () => {
    stubFetch((url) => {
      if (url.includes('/v1/admin/auth/logout')) throw new Error('down');
      return jsonResponse(adminMeBody);
    });

    renderProbe();

    await screen.findByTestId('kind');
    expect(textOf('kind')).toBe('signed-in');
    fireEvent.click(screen.getByRole('button', { name: 'sign-out' }));
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(textOf('kind')).toBe('signed-in');
  });

  it('useAdminRequest marks the session ended on a 401', async () => {
    let call = 0;
    stubFetch((url) => {
      call += 1;
      if (url.includes('/v1/admin/auth/me')) {
        return call === 1 ? jsonResponse(adminMeBody) : errorResponse('UNAUTHENTICATED', 401);
      }
      return errorResponse('NOT_FOUND', 404);
    });

    render(
      <AdminSessionProvider>
        <EndedProbe />
      </AdminSessionProvider>,
    );

    await screen.findByTestId('kind');
    expect(textOf('kind')).toBe('signed-in');
    fireEvent.click(screen.getByRole('button', { name: 'call-admin' }));
    await vi.waitFor(() => {
      expect(textOf('ended')).toBe('true');
    });
    expect(textOf('kind')).toBe('signed-out');
  });
});
