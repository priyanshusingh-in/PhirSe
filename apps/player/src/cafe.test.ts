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
    flavour: 'hindi',
    imagePath: null,
    isOpen: true,
    games: [{ id: 'perfect-pour', name: 'Perfect Pour', description: 'Pour to the line', rewardTitle: 'Free coffee', status: 'OPEN' }],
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
    expect(root.querySelector('.ticket')?.textContent).toContain('Free coffee');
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

  it('offers no round once this player has won today, and keeps the way to the voucher', async () => {
    const game = { id: 'perfect-pour', name: 'Perfect Pour', description: 'Pour to the line', rewardTitle: 'Free coffee', status: 'WON_TODAY' as const };
    const voucher = {
      id: '0f8fad5b-d9cb-469f-a165-70867728950f',
      code: 'ABC234',
      rewardTitle: 'Free coffee',
      cafeName: 'Cafe One',
      status: 'ACTIVE' as const,
      expiresAt: '2030-01-07T18:29:59.000Z',
      staffPinSet: true,
      cafeLanguage: 'en' as const,
      cafeFlavour: 'hindi' as const,
    };
    serve(cafePage('READY', { games: [game], voucher }));
    await openCafe(root, 'cafe-1', true);

    expect(root.querySelector('h1')?.textContent).toBe('You won today!');
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Show my voucher']);
  });

  it('links to the privacy page from the game picker', async () => {
    serve(cafePage('READY'));
    await openCafe(root, 'cafe-1');

    expect(root.querySelector('a[href="/privacy"]')?.textContent).toBe('Privacy Policy');
    expect(root.querySelector('a[href="/terms"]')?.textContent).toBe('Terms');
  });
});

describe('openCafe language', () => {
  it('reads the consent text in the cafe language until the customer chooses', async () => {
    serve(cafePage('NEEDS_CONSENT', { language: 'hi' }));
    await openCafe(root, 'cafe-1');

    expect(root.textContent).toContain('पहले एक ज़रूरी बात');
    expect(document.documentElement.lang).toBe('hi');
  });

  it('a choice made in this session wins over the cafe language', async () => {
    sessionStorage.setItem(LANGUAGE_KEY, 'en');
    serve(cafePage('NEEDS_CONSENT', { language: 'hi' }));
    await openCafe(root, 'cafe-1');

    expect(root.textContent).toContain('One thing first');
  });

  it('keeps the buttons and headings in English, with the local hello above them', async () => {
    serve(cafePage('READY', { language: 'hi', flavour: 'tamil' }));
    await openCafe(root, 'cafe-1');

    expect(root.querySelector('h1')?.textContent).toBe('Vaanga, vilayaadalaam!');
    expect(document.documentElement.lang).toBe('en');
  });

  it('shows no local line for an English-only cafe', async () => {
    serve(cafePage('READY', { flavour: 'none' }));
    await openCafe(root, 'cafe-1');

    expect(root.querySelector('h1')?.textContent).toBe('Ready to play?');
  });
});

describe('the result of a round', () => {
  const loss = { outcome: 'LOSS', score: 76, highScoreToday: 90, nearMiss: true, consolationText: '10% off a bun' };

  /** Plays one real round; the server's answer to it is `result`. */
  async function finish(result: object): Promise<void> {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const path = input instanceof Request ? input.url : input.toString();
        const body = path.endsWith('/v1/play/sessions/start')
          ? { sessionToken: '0f8fad5b-d9cb-469f-a165-70867728950e', seed: 'a1b2c3d4', config: { difficulty: 'normal' } }
          : path.endsWith('/v1/play/sessions/complete')
            ? result
            : cafePage('READY');
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }),
    );
    await openCafe(root, 'cafe-1');
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Play Perfect Pour')?.click();
    await vi.waitFor(() => {
      expect(root.querySelector('canvas')).not.toBeNull();
    });
    const canvas = root.querySelector('canvas');
    for (let cup = 0; cup < 3; cup += 1) {
      canvas?.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
      await vi.advanceTimersByTimeAsync(1000);
      canvas?.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
      await vi.advanceTimersByTimeAsync(1200);
    }
    vi.useRealTimers();
    await vi.waitFor(() => {
      expect(screen()).not.toBe('submitting');
      expect(screen()).not.toBe('playing');
    });
  }
  const buttons = () => [...root.querySelectorAll('button')].map((b) => b.textContent);

  it('a near miss: the server score, the gap, the consolation and another go', async () => {
    await finish(loss);

    expect(screen()).toBe('lost');
    expect(root.querySelector('h1')?.textContent).toBe('Bas thoda sa reh gaya!');
    expect(root.querySelector('.score strong')?.textContent).toBe('76');
    expect(root.textContent).toContain('4 points short of Free coffee');
    expect(root.querySelector('.consolation')?.textContent).toBe('From Cafe One10% off a bun');
    expect(buttons()).toContain('Play again');
  });

  it('a plain loss without consolation', async () => {
    await finish({ ...loss, score: 30, nearMiss: false, consolationText: null });

    expect(root.querySelector('h1')?.textContent).toBe('Koi na, phir try karo!');
    expect(root.querySelector('.consolation')).toBeNull();
  });

  it('sold out: Back, and no Play again', async () => {
    await finish({ outcome: 'SOLD_OUT', score: 91, highScoreToday: 91 });

    expect(screen()).toBe('sold-out');
    expect(root.textContent).toContain('Come back tomorrow');
    expect(buttons()).toContain('Back');
    expect(buttons()).not.toContain('Play again');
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
