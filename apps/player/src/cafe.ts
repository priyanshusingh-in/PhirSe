import {
  cafePageSchema,
  roundResultSchema,
  startSessionResponseSchema,
  textOnAccent,
  type CafePage,
  type GameHandle,
  type GameModule,
  type PlayableGame,
  type RoundResult,
} from '@phirse/shared';
import { button, el, messageOf, show } from './dom';
import { API_BASE, ApiError, call } from './request';
import { askConsent, signIn } from './signin';
import { isMuted, setMuted } from './sound';

/** Each game is its own chunk, loaded when it is played. */
const GAME_REGISTRY: Record<string, (() => Promise<GameModule<HTMLElement>>) | undefined> = {
  'perfect-pour': () => import('./games/perfect-pour').then((module) => module.perfectPour),
};

const RETRY_DELAYS_MS = [1000, 2000, 4000];

/** Everything at `/<cafe-slug>`. One screen at a time. */
export async function openCafe(root: HTMLElement, slug: string): Promise<void> {
  let cafe: CafePage;
  try {
    cafe = await call(`/v1/play/tenants/${encodeURIComponent(slug)}`, cafePageSchema);
  } catch (error) {
    const missing = error instanceof ApiError && error.code === 'NOT_FOUND';
    show(
      root,
      missing ? 'not-found' : 'unavailable',
      null,
      el('h1', { textContent: missing ? 'No cafe at this address' : 'We could not reach PhirSe' }),
      el('p', { textContent: missing ? 'Scan the QR code at your cafe again.' : messageOf(error) }),
      missing ? null : button('Try again', () => void openCafe(root, slug)),
    );
    return;
  }

  const header = () => {
    const bar = el('header', { className: 'top-bar cafe-bar' }, el('span', { className: 'cafe-name', textContent: cafe.name }));
    bar.style.background = cafe.accent;
    bar.style.color = textOnAccent(cafe.accent);
    if (cafe.imagePath !== null) {
      bar.prepend(el('img', { className: 'cafe-logo', src: `${API_BASE}${cafe.imagePath}`, alt: '' }));
    }
    return bar;
  };
  const reload = () => void openCafe(root, slug);
  const playable = cafe.games.filter((game) => GAME_REGISTRY[game.id]);

  if (cafe.voucher) {
    const { showVoucher } = await import('./voucher');
    showVoucher(root, cafe.voucher, header, () => {
      cafe.voucher = null;
      home();
    });
    return;
  }
  home();

  function home(): void {
    if (!cafe.isOpen || playable.length === 0) {
      show(root, 'cafe-closed', header(), el('h1', { textContent: 'Not playing right now' }), el('p', { textContent: 'Ask the staff, or come back later.' }));
    } else if (cafe.visitor === 'SIGNED_OUT') {
      signIn(root, cafe, header, reload);
    } else if (cafe.visitor === 'NEEDS_CONSENT') {
      askConsent(root, cafe, header, reload);
    } else {
      const high = cafe.highScoreToday === null ? null : el('p', { className: 'pill', textContent: `Today's best score: ${String(cafe.highScoreToday)}` });
      const cards = playable.map((game) =>
        el(
          'section',
          { className: 'card' },
          el('h2', { textContent: game.name }),
          el('p', { textContent: game.description }),
          el('p', { textContent: `Win: ${game.rewardTitle}` }),
          button(`Play ${game.name}`, () => void play(game)),
        ),
      );
      show(root, 'picker', header(), el('h1', { textContent: 'Ready to play?' }), high, ...cards);
    }
  }

  function problem(error: unknown): void {
    if (error instanceof ApiError && (error.code === 'UNAUTHENTICATED' || error.code === 'CONSENT_REQUIRED')) {
      cafe.visitor = error.code === 'UNAUTHENTICATED' ? 'SIGNED_OUT' : 'NEEDS_CONSENT';
      home();
      return;
    }
    show(root, 'round-refused', header(), el('h1', { textContent: 'Not this time' }), el('p', { role: 'alert', textContent: messageOf(error) }), button('Back', reload));
  }

  async function play(game: PlayableGame): Promise<void> {
    show(root, 'loading', header(), el('p', { className: 'loading', textContent: 'Loading' }));
    let handle: GameHandle;
    try {
      const load = GAME_REGISTRY[game.id];
      if (!load) return;
      const module = await load();
      const session = await call('/v1/play/sessions/start', startSessionResponseSchema, { slug, gameId: game.id });
      const host = el('div', { className: 'game' });
      const mute = button(isMuted() ? 'Sound off' : 'Sound on', () => {
        setMuted(!isMuted());
        mute.textContent = isMuted() ? 'Sound off' : 'Sound on';
      }, 'button-link');
      show(root, 'playing', header(), mute, host);
      handle = module.mount(host, {
        seed: session.seed,
        config: session.config,
        accent: cafe.accent,
        muted: isMuted(),
        language: cafe.language === 'hi' ? 'hi' : 'en',
        onFinish: (telemetry) => {
          handle.destroy();
          void submit(game, session.sessionToken, telemetry);
        },
      });
    } catch (error) {
      problem(error);
    }
  }

  /** Send the round, waiting longer after each network failure. The server answers a repeat with the same result. */
  async function submit(game: PlayableGame, sessionToken: string, telemetry: unknown): Promise<void> {
    show(root, 'submitting', header(), el('p', { className: 'loading', textContent: 'Checking your pour' }));
    for (let attempt = 0; ; attempt += 1) {
      try {
        await result(game, await call('/v1/play/sessions/complete', roundResultSchema, { sessionToken, telemetry }));
        return;
      } catch (error) {
        const offline = error instanceof ApiError && error.code === 'NETWORK';
        const delay = RETRY_DELAYS_MS[attempt];
        if (offline && delay !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        if (offline) {
          show(
            root,
            'submit-failed',
            header(),
            el('h1', { textContent: 'Your score is waiting' }),
            el('p', { textContent: messageOf(error) }),
            button('Send again', () => void submit(game, sessionToken, telemetry)),
          );
          return;
        }
        problem(error);
        return;
      }
    }
  }

  async function result(game: PlayableGame, round: RoundResult): Promise<void> {
    cafe.highScoreToday = round.highScoreToday;
    if (round.outcome === 'WIN') {
      const { showVoucher } = await import('./voucher');
      showVoucher(root, round.voucher, header, reload);
      return;
    }
    const soldOut = round.outcome === 'SOLD_OUT';
    show(
      root,
      soldOut ? 'sold-out' : 'lost',
      header(),
      el('h1', { textContent: soldOut ? "Today's rewards are gone" : round.nearMiss ? 'So close' : 'Not this time' }),
      el('p', { textContent: `You scored ${String(round.score)}. Today's best: ${String(round.highScoreToday)}.` }),
      round.outcome === 'LOSS' && round.consolationText !== null ? el('p', { textContent: round.consolationText }) : null,
      soldOut ? button('Back', reload) : button('Play again', () => void play(game)),
    );
  }
}
