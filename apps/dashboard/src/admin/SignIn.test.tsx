import { fireEvent, render, screen } from '@testing-library/react';
import { Outlet, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminSessionProvider, useAdminSession } from './session';
import { SignIn, groupKey } from './SignIn';

const ADMIN = { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' };
const SECRET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const OTPAUTH_URI = `otpauth://totp/PhirSe:admin%40example.com?secret=${SECRET}&issuer=PhirSe&algorithm=SHA1&digits=6&period=30`;
const RECOVERY_CODES = Array.from({ length: 10 }, (_, index) => `RC${String(index).padStart(2, '0')}-AAAAA`);
const PASSWORD = 'correct-horse-battery-1';

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function errorResponse(code: string, status: number, headers?: Record<string, string>): Response {
  return jsonResponse({ code, message: `${code} message` }, status, headers);
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function bodyText(body: BodyInit | null | undefined): string {
  return typeof body === 'string' ? body : '';
}

type Handler = (url: string, init: RequestInit | undefined) => Response | Promise<Response>;

/** Stub fetch; every request must be answered explicitly or the test fails. */
function stubApi(handler: Handler) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    try {
      return Promise.resolve(handler(url, init));
    } catch {
      return Promise.reject(new TypeError('Failed to fetch'));
    }
  });
  return fetchMock;
}

/** Default handler: signed out on /auth/me, everything else delegated. */
function signedOutMe(handler: Handler): Handler {
  return (url, init) => {
    if (url.includes('/v1/admin/auth/me')) return errorResponse('UNAUTHENTICATED', 401);
    return handler(url, init);
  };
}

function AdminHome() {
  const { state } = useAdminSession();
  return (
    <main data-screen="admin-home">
      <h1>Admin home</h1>
      <p>{state.kind === 'signed-in' ? `Signed in as ${state.admin.email}.` : state.kind}</p>
    </main>
  );
}

function renderApp(initialEntries: Array<string | { pathname: string; state?: unknown }> = [
  '/admin/sign-in',
]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route
          element={
            <AdminSessionProvider>
              <Outlet />
            </AdminSessionProvider>
          }
          path="/admin"
        >
          <Route element={<SignIn />} path="sign-in" />
          <Route element={<AdminHome />} index />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function bodiesFor(fetchMock: ReturnType<typeof stubApi>, urlPart: string): Array<Record<string, unknown>> {
  return fetchMock.mock.calls
    .filter((call) => urlOf(call[0]).includes(urlPart))
    .map((call) => JSON.parse(bodyText(call[1]?.body)) as Record<string, unknown>);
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

function alertText(): string {
  return screen.getByRole('alert').textContent;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('sign-in with an authenticator code', () => {
  it('step 1 sends email and password only, step 2 sends the code, and success lands on /admin', async () => {
    let loginCount = 0;
    const fetchMock = stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') {
          loginCount += 1;
          if (loginCount === 1) return errorResponse('TOTP_REQUIRED', 401);
          return jsonResponse({ admin: ADMIN });
        }
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );

    renderApp();

    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    fill('Email', '  admin@example.com  ');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // 401 TOTP_REQUIRED moves to the code step and removes the password field
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();

    // step 1 sent no `code` key at all, with the trimmed email
    const loginBodies = bodiesFor(fetchMock, '/v1/admin/auth/login');
    expect(loginBodies).toHaveLength(1);
    const firstBody = loginBodies[0] ?? {};
    expect(Object.keys(firstBody).sort()).toEqual(['email', 'password']);
    expect(firstBody.email).toBe('admin@example.com');
    expect(firstBody.password).toBe(PASSWORD);

    fill('Code', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Signed in as admin@example.com.')).toBeTruthy();
    const allLogins = bodiesFor(fetchMock, '/v1/admin/auth/login');
    expect(allLogins).toHaveLength(2);
    expect(allLogins[1]?.code).toBe('123456');
    expect(allLogins[1]?.password).toBe(PASSWORD);

    // no password or code anywhere persistent
    expect(storageText()).not.toContain(PASSWORD);
    expect(storageText()).not.toContain('123456');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('accepts a recovery code as the code, trimmed but otherwise unchanged', async () => {
    const fetchMock = stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') {
          const body = JSON.parse(bodyText(init.body)) as Record<string, unknown>;
          if (body.code === undefined) return errorResponse('TOTP_REQUIRED', 401);
          return jsonResponse({ admin: ADMIN });
        }
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );

    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Enter your code' });
    fill('Code', '  ABCDE-FGHIJ  ');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Signed in as admin@example.com.')).toBeTruthy();
    expect(bodiesFor(fetchMock, '/v1/admin/auth/login')[1]?.code).toBe('ABCDE-FGHIJ');
  });
});

describe('first sign-in: authenticator enrolment', () => {
  function enrolmentApi(confirmResponse: () => Response) {
    return stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') {
          return errorResponse('TOTP_ENROLMENT_REQUIRED', 403);
        }
        if (url.includes('/v1/admin/auth/enrol/start') && init?.method === 'POST') {
          return jsonResponse({ secret: SECRET, otpauthUri: OTPAUTH_URI });
        }
        if (url.includes('/v1/admin/auth/enrol/confirm') && init?.method === 'POST') {
          return confirmResponse();
        }
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );
  }

  it('403 starts exactly one enrol/start, shows the grouped key and QR, and confirm shows the recovery codes', async () => {
    const fetchMock = enrolmentApi(() =>
      jsonResponse({ admin: ADMIN, recoveryCodes: RECOVERY_CODES }),
    );

    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // exactly one enrol/start call with the email and password
    expect(
      await screen.findByRole('heading', { name: 'Set up your authenticator app' }),
    ).toBeTruthy();
    const startBodies = bodiesFor(fetchMock, '/v1/admin/auth/enrol/start');
    expect(startBodies).toHaveLength(1);
    expect(startBodies[0]).toEqual({ email: 'admin@example.com', password: PASSWORD });

    // grouped setup key (spaces every 4), QR image role, code field
    expect(document.getElementById('signin-setup-key')?.textContent).toBe(groupKey(SECRET));
    expect(groupKey(SECRET)).toBe('ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567');
    expect(screen.getByRole('img', { name: 'QR code for the authenticator app' })).toBeTruthy();
    expect(screen.getByLabelText('Code')).toBeTruthy();

    // a code that is not 6 digits never calls the API
    fill('Code', '12345');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm code' }));
    await screen.findByRole('alert');
    expect(alertText()).toBe('Check the fields and try again.');
    expect(fetchMock.mock.calls.some((call) => urlOf(call[0]).includes('/v1/admin/auth/enrol/confirm'))).toBe(
      false,
    );

    // a 6-digit code calls enrol/confirm and shows the ten recovery codes
    fill('Code', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm code' }));
    expect(await screen.findByRole('heading', { name: 'Save your recovery codes' })).toBeTruthy();
    expect(bodiesFor(fetchMock, '/v1/admin/auth/enrol/confirm')[0]?.code).toBe('123456');
    for (const code of RECOVERY_CODES) {
      expect(screen.getByText(code)).toBeTruthy();
    }
    // still on the recovery screen although the session is now signed in
    expect(screen.queryByText('Signed in as admin@example.com.')).toBeNull();

    // Continue is disabled until the box is ticked
    const continueButton = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Continue to Super-Admin',
    });
    expect(continueButton.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('I have saved these codes'));
    expect(continueButton.disabled).toBe(false);
    fireEvent.click(continueButton);
    expect(await screen.findByText('Signed in as admin@example.com.')).toBeTruthy();
    expect(storageText()).not.toContain(PASSWORD);
  });

  it('copy buttons copy the ungrouped key and the ten lines, and report a clipboard failure', async () => {
    enrolmentApi(() => jsonResponse({ admin: ADMIN, recoveryCodes: RECOVERY_CODES }));
    const writeText = vi.fn<(text: string) => Promise<void>>();
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Set up your authenticator app' });

    writeText.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Copy key' }));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(SECRET);
    });

    fill('Code', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm code' }));
    await screen.findByRole('heading', { name: 'Save your recovery codes' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy codes' }));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(RECOVERY_CODES.join('\n'));
    });

    writeText.mockRejectedValue(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy codes' }));
    await screen.findByRole('alert');
    expect(alertText()).toBe('Could not copy. Select the text and copy it yourself.');
    expect(screen.getByText(RECOVERY_CODES[0] ?? '')).toBeTruthy();
  });
});

describe('sign-in errors', () => {
  function loginFails(response: () => Response) {
    return stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') return response();
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );
  }

  async function submitCredentials(): Promise<void> {
    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('alert');
  }

  it('INVALID_CREDENTIALS shows its exact message, linked to the field, and the form can be submitted again', async () => {
    const fetchMock = loginFails(() => errorResponse('INVALID_CREDENTIALS', 401));

    await submitCredentials();

    expect(alertText()).toBe('Email, password or code is wrong. Check them and try again.');
    expect(screen.getByLabelText('Email').getAttribute('aria-describedby')).toBe('sign-in-error');
    expect(storageText()).not.toContain(PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => {
      expect(bodiesFor(fetchMock, '/v1/admin/auth/login')).toHaveLength(2);
    });
  });

  it('RATE_LIMITED with Retry-After 896 says 15 minutes', async () => {
    loginFails(() => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '896' }));
    await submitCredentials();
    expect(alertText()).toBe('Too many attempts. Try again in 15 minutes.');
  });

  it('RATE_LIMITED with Retry-After 30 says 1 minute', async () => {
    loginFails(() => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '30' }));
    await submitCredentials();
    expect(alertText()).toBe('Too many attempts. Try again in 1 minute.');
  });

  it('RATE_LIMITED without the header says "later"', async () => {
    loginFails(() => errorResponse('RATE_LIMITED', 429));
    await submitCredentials();
    expect(alertText()).toBe('Too many attempts. Try again later.');
  });

  it('VALIDATION_ERROR shows its message', async () => {
    loginFails(() => errorResponse('VALIDATION_ERROR', 400));
    await submitCredentials();
    expect(alertText()).toBe('Check the fields and try again.');
  });

  it('a network failure shows the network message', async () => {
    stubApi(
      signedOutMe(() => {
        throw new Error('offline');
      }),
    );
    await submitCredentials();
    expect(alertText()).toBe('Could not reach PhirSe. Check your connection and try again.');
  });

  it('an unknown API error code shows the generic message', async () => {
    loginFails(() => errorResponse('INTERNAL_ERROR', 500));
    await submitCredentials();
    expect(alertText()).toBe('Something went wrong. Try again.');
  });

  it('CONFLICT during setup returns to step 1 with its message', async () => {
    stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') {
          return errorResponse('TOTP_ENROLMENT_REQUIRED', 403);
        }
        if (url.includes('/v1/admin/auth/enrol/start')) return errorResponse('CONFLICT', 409);
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );

    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    await screen.findByRole('alert');
    expect(alertText()).toBe('The authenticator is already set up. Sign in with your code.');
  });

  it('after a RATE_LIMITED response, advancing a minute makes no further request', async () => {
    const fetchMock = loginFails(() => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '896' }));

    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('alert');
    const countAfter429 = fetchMock.mock.calls.length;

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.advanceTimersByTime(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });

    expect(fetchMock.mock.calls.length).toBe(countAfter429);
  });

  it('disables the submit button with its busy text while a request is pending', async () => {
    let resolveLogin: (response: Response) => void = () => {};
    const loginPromise = new Promise<Response>((resolve) => {
      resolveLogin = resolve;
    });
    const fetchMock = stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') return loginPromise;
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );

    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Checking' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    resolveLogin(jsonResponse({ admin: ADMIN }));
    expect(await screen.findByText('Signed in as admin@example.com.')).toBeTruthy();
    expect(bodiesFor(fetchMock, '/v1/admin/auth/login')).toHaveLength(1);
  });
});

describe('guards and accessibility', () => {
  it('redirects a signed-in admin away from /admin/sign-in to /admin', async () => {
    stubApi((url) => {
      if (url.includes('/v1/admin/auth/me')) return jsonResponse({ admin: ADMIN });
      throw new Error(`unexpected ${url}`);
    });

    renderApp(['/admin/sign-in']);

    expect(await screen.findByText('Signed in as admin@example.com.')).toBeTruthy();
  });

  it('shows the session-ended note when redirected with ended=true', async () => {
    stubApi((url) => {
      if (url.includes('/v1/admin/auth/me')) return errorResponse('UNAUTHENTICATED', 401);
      throw new Error(`unexpected ${url}`);
    });

    renderApp([{ pathname: '/admin/sign-in', state: { ended: true } }]);

    expect(await screen.findByText('Your session ended. Sign in again.')).toBeTruthy();
  });

  it('renders server text as text, never as markup', async () => {
    const evilEmail = '<img src=x onerror=alert(1)>';
    stubApi((url) => {
      if (url.includes('/v1/admin/auth/me')) {
        return jsonResponse({ admin: { id: ADMIN.id, email: evilEmail } });
      }
      throw new Error(`unexpected ${url}`);
    });

    renderApp(['/admin/sign-in']);

    expect(await screen.findByText(`Signed in as ${evilEmail}.`)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();

    vi.unstubAllGlobals();
    stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') {
          return jsonResponse(
            { code: 'INVALID_CREDENTIALS', message: '<script>alert(1)</script>' },
            401,
          );
        }
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );
    renderApp();
    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('alert');
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
  });

  it('every screen has one h1 and one main, inputs have labels, and the step heading gets focus', async () => {
    stubApi(
      signedOutMe((url, init) => {
        if (url.includes('/v1/admin/auth/login') && init?.method === 'POST') {
          return errorResponse('TOTP_REQUIRED', 401);
        }
        throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
      }),
    );

    renderApp();
    expect(await screen.findByRole('heading', { name: 'Sign in to Super-Admin' })).toBeTruthy();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();

    fill('Email', 'admin@example.com');
    fill('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const codeHeading = await screen.findByRole('heading', { name: 'Enter your code' });
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getByLabelText('Code')).toBeTruthy();
    // The heading is focused in an effect, which can run just after it appears.
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(codeHeading);
    });
  });
});
