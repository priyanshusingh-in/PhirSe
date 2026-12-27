import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CafePage, VisitorState } from '@phirse/shared';
import { openCafe } from './cafe';
import { LANGUAGE_KEY } from './language';

let root: HTMLDivElement;

beforeEach(() => {
  root = document.createElement('div');
  document.body.replaceChildren(root);
  history.replaceState(null, '', '/cafe-1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  document.body.replaceChildren();
});

function cafePage(visitor: VisitorState, overrides: Partial<CafePage> = {}): CafePage {
  return {
    slug: 'cafe-1',
    name: 'Cafe One',
    accent: '#8b5a2b',
    language: 'en',
    imagePath: null,
    isOpen: true,
    games: [{ id: 'perfect-pour', name: 'Perfect Pour', description: 'Pour to the line', rewardTitle: 'Free coffee' }],
    highScoreToday: null,
    visitor,
    deletionDate: null,
    voucher: null,
    ...overrides,
  };
}

function serve(page: CafePage): void {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(page), { status: 200, headers: { 'Content-Type': 'application/json' } }))),
  );
}

function screen(): string | undefined {
  return root.querySelector<HTMLElement>('[data-screen]')?.dataset.screen;
}

describe('openCafe by visitor state', () => {
  it('signed out: the Google sign-in, returning to this cafe', async () => {
    serve(cafePage('SIGNED_OUT'));
    await openCafe(root, 'cafe-1');

    expect(screen()).toBe('sign-in');
    expect(root.querySelector('a.google-button')?.getAttribute('href')).toBe('/v1/auth/google/start?return=%2Fcafe-1');
  });

  it('needs consent: the consent screen', async () => {
    serve(cafePage('NEEDS_CONSENT'));
    await openCafe(root, 'cafe-1');

    expect(screen()).toBe('consent');
  });

  it('ready: the game picker', async () => {
    serve(cafePage('READY'));
    await openCafe(root, 'cafe-1');

    expect(screen()).toBe('picker');
    expect(root.textContent).toContain('Play Perfect Pour');
  });

  it('deletion pending: the restore screen with the day of deletion, and no game', async () => {
    serve(cafePage('DELETION_PENDING', { deletionDate: '2027-01-24' }));
    await openCafe(root, 'cafe-1');

    expect(screen()).toBe('deletion-pending');
    expect(root.textContent).toContain('will be deleted on 24 January 2027. Restore it?');
    expect(root.textContent).not.toContain('Play Perfect Pour');
    expect(root.querySelector('button')?.textContent).toBe('Restore');
  });

  it('closed cafe: the closed screen for a ready visitor', async () => {
    serve(cafePage('READY', { isOpen: false }));
    await openCafe(root, 'cafe-1');

    expect(screen()).toBe('cafe-closed');
  });

  it('shows the retry message once after a failed sign-in and removes the query', async () => {
    history.replaceState(null, '', '/cafe-1?signin=failed');
    serve(cafePage('SIGNED_OUT'));
    await openCafe(root, 'cafe-1');

    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Sign-in did not work. Please try again.');
    expect(location.search).toBe('');
  });

  it('links to the privacy page from the game picker', async () => {
    serve(cafePage('READY'));
    await openCafe(root, 'cafe-1');

    expect(root.querySelector('a[href="/privacy"]')?.textContent).toBe('Privacy');
  });
});

describe('openCafe language', () => {
  it('uses the cafe language until the customer chooses', async () => {
    serve(cafePage('SIGNED_OUT', { language: 'hi' }));
    await openCafe(root, 'cafe-1');

    expect(root.textContent).toContain('खेलें और जीतें');
    expect(document.documentElement.lang).toBe('hi');
  });

  it('a choice made in this session wins over the cafe language', async () => {
    sessionStorage.setItem(LANGUAGE_KEY, 'en');
    serve(cafePage('SIGNED_OUT', { language: 'hi' }));
    await openCafe(root, 'cafe-1');

    expect(root.textContent).toContain('Play and win');
    expect(document.documentElement.lang).toBe('en');
  });

  it('a Hinglish cafe gets English screens', async () => {
    serve(cafePage('SIGNED_OUT', { language: 'hinglish' }));
    await openCafe(root, 'cafe-1');

    expect(root.textContent).toContain('Play and win');
  });
});

describe('leaving a round', () => {
  it('Back removes the game, returns to the picker and sends no result', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const paths: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const path = input instanceof Request ? input.url : input.toString();
        paths.push(path);
        const body = path.endsWith('/v1/play/sessions/start')
          ? { sessionToken: '0f8fad5b-d9cb-469f-a165-70867728950e', seed: 'a1b2c3d4', config: { difficulty: 'normal' } }
          : cafePage('READY');
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }),
    );
    await openCafe(root, 'cafe-1');
    const click = (text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === text)?.click();
    click('Play Perfect Pour');
    await vi.waitFor(() => {
      expect(root.querySelector('canvas')).not.toBeNull();
    });

    const stopped = vi.spyOn(window, 'cancelAnimationFrame');

    click('Back');

    await vi.waitFor(() => {
      expect(screen()).toBe('picker');
    });
    expect(root.querySelector('canvas')).toBeNull();
    expect(stopped).toHaveBeenCalled();
    expect(paths.filter((path) => path.includes('complete'))).toEqual([]);
  });
});
