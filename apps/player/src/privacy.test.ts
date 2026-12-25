import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPrivacy } from './privacy';

let root: HTMLDivElement;

beforeEach(() => {
  root = document.createElement('div');
  document.body.replaceChildren(root);
  history.replaceState(null, '', '/privacy');
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Answers the account state and the contact; anything else is a test failure. */
function serveAccount(session: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      const body = path === '/v1/auth/session' ? session : path === '/v1/privacy/contact' ? { supportEmail: 'hello@bytefwd.tech', grievanceOfficer: null } : undefined;
      if (body === undefined) throw new Error(`unexpected request ${path}`);
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }),
  );
}

/** Let the background session and contact answers land. */
async function settle(): Promise<void> {
  await vi.waitFor(() => {
    expect(root.querySelector('.loading')).toBeNull();
  });
}

function buttonWith(text: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((button) => button.textContent === text);
}

describe('openPrivacy account card', () => {
  it('signed out: Continue with Google, returning to /privacy', async () => {
    serveAccount({ state: 'SIGNED_OUT' });
    openPrivacy(root);
    await settle();

    expect(root.querySelector('a.google-button')?.getAttribute('href')).toBe('/v1/auth/google/start?return=%2Fprivacy');
    expect(buttonWith('Delete my account')).toBeUndefined();
  });

  it('active: Delete my account asks for a confirm step first', async () => {
    serveAccount({ state: 'ACTIVE' });
    openPrivacy(root);
    await settle();

    expect(root.querySelector('a.google-button')).toBeNull();
    buttonWith('Delete my account')?.click();
    expect(buttonWith('Yes, delete my account')).toBeDefined();
    expect(buttonWith('Cancel')).toBeDefined();
  });

  it('deletion pending: the day of deletion, Restore and Sign out', async () => {
    serveAccount({ state: 'DELETION_PENDING', deletionDate: '2027-01-24' });
    openPrivacy(root);
    await settle();

    expect(root.textContent).toContain('Your account will be deleted on 24 January 2027. Restore it?');
    expect(buttonWith('Restore my account')).toBeDefined();
    expect(buttonWith('Sign out')).toBeDefined();
    expect(buttonWith('Delete my account')).toBeUndefined();
  });

  it('keeps the stop link working without a session', async () => {
    history.replaceState(null, '', '/privacy#token=abc');
    serveAccount({ state: 'SIGNED_OUT' });
    openPrivacy(root);
    await settle();

    expect(buttonWith('Stop all messages')).toBeDefined();
  });
});
