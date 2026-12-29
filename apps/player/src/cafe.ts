import {
  cafePageSchema,
  okResponseSchema,
  roundResultSchema,
  startSessionResponseSchema,
  type Voucher,
  FLAVOUR_LINES,
  perfectPourConfigSchema,
  winScoreFor,
  type CafePage,
  type GameHandle,
  type GameModule,
  type PlayableGame,
  type RoundResult,
} from '@phirse/shared';
import { button, el, legalLine, longDate, messageOf, show } from './dom';
import { takeSignInFailed } from './google';
import { chosenLanguage } from './language';
import { API_BASE, ApiError, call } from './request';
import { askConsent, signIn } from './signin';
import { isMuted, setMuted } from './sound';

/** Each game is its own chunk, loaded when it is played. */
const GAME_REGISTRY: Record<string, (() => Promise<GameModule<HTMLElement>>) | undefined> = {
  'perfect-pour': () => import('./games/perfect-pour').then((module) => module.perfectPour),
};

const RETRY_DELAYS_MS = [1000, 2000, 4000];

const COPY = {
  noCafe: 'No cafe at this address',
  scanAgain: 'Scan the QR code at your cafe again.',
  unreachable: 'We could not reach PhirSe',
  tryAgain: 'Try again',
  closed: 'Not playing right now',
  askStaff: 'Ask the staff, or come back later.',
  ready: 'Ready to play?',
  prize: "Today's prize",
  bestToday: 'Best today',
  play: (name: string) => `Play ${name}`,
  restoreTitle: 'Your account is set for deletion',
  restoreText: (date: string | null) =>
    date === null ? 'Your account will be deleted. Restore it?' : `Your account will be deleted on ${date}. Restore it?`,
  restore: 'Restore',
  signOut: 'Sign out',
  loading: 'Loading',
  soundOn: 'Sound on',
  soundOff: 'Sound off',
  checking: 'Checking your pour',
  waiting: 'Your score is waiting',
  sendAgain: 'Send again',
  soldOut: "Today's rewards are gone",
  back: 'Back',
  close: 'So close',
  notThisTime: 'Not this time',
  refused: 'That did not work',
  playAgain: 'Play again',
  offerFrom: (cafe: string) => `From ${cafe}`,
  wonTitle: 'You won today!',
  goneTitle: 'All gone for today',
  playedTitle: 'No tries left today',
  playedPrize: "Today's prize",
  wonPrize: 'Won today',
  gonePrize: "Today's prize is gone",
  tomorrow: 'Come back tomorrow for another.',
  triesTomorrow: 'Come back tomorrow to try again.',
  showVoucher: 'Show my voucher',
  winToday: 'Win today',
  signInTitle: 'Play and win',
  average: 'Your average',
  short: (points: number, reward: string) => `${String(points)} ${points === 1 ? 'point' : 'points'} short of ${reward}`,
  comeBack: 'Come back tomorrow',
};

/** Everything at `/<cafe-slug>`. One screen at a time. An unused voucher opens first, unless `atHome`. */
export async function openCafe(root: HTMLElement, slug: string, atHome = false): Promise<void> {
  const signInFailed = takeSignInFailed();
  const screen = (name: string, head: Node | null, ...children: (Node | string | null)[]): void => {
    show(root, name, head, ...children);
  };
  let cafe: CafePage;
  try {
    cafe = await call(`/v1/play/tenants/${encodeURIComponent(slug)}`, cafePageSchema);
  } catch (error) {
    const missing = error instanceof ApiError && error.code === 'NOT_FOUND';
    screen(
      missing ? 'not-found' : 'unavailable',
      null,
      el('h1', { textContent: missing ? COPY.noCafe : COPY.unreachable }),
      el('p', { textContent: missing ? COPY.scanAgain : messageOf(error) }),
      missing ? null : button(COPY.tryAgain, () => void openCafe(root, slug)),
    );
    return;
  }
  // Only the consent screen, a legal text, is read in the player's chosen language.
  const language = chosenLanguage(cafe.language);
  const lines = FLAVOUR_LINES[cafe.flavour];

  /** The cafe's awning in its own colour, with its name on a sign. `controls` hang on it while a round is played. */
  const header = (...controls: Node[]) => {
    const sign = el('span', { className: 'sign' }, el('span', { className: 'cafe-name', textContent: cafe.name }));
    if (cafe.imagePath !== null) {
      sign.prepend(el('img', { className: 'cafe-logo', src: `${API_BASE}${cafe.imagePath}`, alt: '' }));
    }
    const bar = el('header', { className: 'awning' }, sign, ...controls);
    bar.style.setProperty('--accent', cafe.accent);
    return bar;
  };
  const mascot = (art: 'welcome' | 'pour') => el('img', { className: `chotu ${art}`, src: `/art/chotu-${art}.webp`, alt: '' });
  /** The score against the line that wins, so the gap is seen before it is read. Both are out of 100. */
  const meter = (score: number, winScore: number) => {
    const bar = el('div', { className: score >= winScore ? 'meter' : 'meter short', ariaHidden: 'true' }, el('span', { className: 'fill' }), el('span', { className: 'goal' }));
    bar.style.setProperty('--score', `${String(score)}%`);
    bar.style.setProperty('--win', `${String(winScore)}%`);
    return bar;
  };
  const stat = (label: string, value: string) =>
    el('div', { className: 'stub' }, el('small', { textContent: label }), el('strong', { textContent: value }));
  const reload = () => void openCafe(root, slug);
  const playable = cafe.games.filter((game) => GAME_REGISTRY[game.id]);

  /** The voucher with a way back home. After a used or ended one the page is read again, so the next one shows. */
  async function openVoucher(voucher: Voucher, back: () => void): Promise<void> {
    const { showVoucher } = await import('./voucher');
    const shared = {
      imageUrl: cafe.imagePath === null ? null : `${API_BASE}${cafe.imagePath}`,
      link: `${location.origin}/${encodeURIComponent(slug)}`,
    };
    showVoucher(root, voucher, shared, header, back, reload);
  }

  if (cafe.voucher && !atHome) {
    await openVoucher(cafe.voucher, home);
    return;
  }
  home();

  function home(): void {
    const voucher = cafe.voucher;
    const mine = voucher ? button(COPY.showVoucher, () => void openVoucher(voucher, home)) : null;
    if (cafe.visitor === 'DELETION_PENDING') {
      restoreScreen(cafe.deletionDate);
    } else if (!cafe.isOpen || playable.length === 0) {
      screen('cafe-closed', header(), el('h1', { textContent: COPY.closed }), el('p', { textContent: COPY.askStaff }), mine);
    } else if (cafe.visitor === 'SIGNED_OUT') {
      // What is at stake, before anything is asked of the visitor.
      // One headline: the cafe's own line, or English where it has none.
      const headline = el('h1', { textContent: lines.hello || COPY.signInTitle });
      const [first] = playable;
      const prize = first?.status === 'GONE_TODAY' ? el('div', { className: 'ticket' }, el('div', {}, el('strong', { textContent: COPY.gonePrize }))) : el('div', { className: 'ticket' }, el('div', {}, el('small', { textContent: COPY.winToday }), el('strong', { textContent: first?.rewardTitle ?? '' })));
      signIn(root, header, signInFailed, [mascot('welcome'), headline], prize);
    } else if (cafe.visitor === 'NEEDS_CONSENT') {
      askConsent(root, cafe, header, reload, language);
    } else {
      // The best score is the cafe's, not one game's, so it shows once, on the first ticket.
      const best = cafe.highScoreToday === null ? null : String(cafe.highScoreToday);
      const cards = playable.map((game, index) =>
        el(
          'section',
          { className: 'offer' },
          el(
            'div',
            { className: 'ticket' },
            el(
              'div',
              {},
              el('small', { textContent: game.status === 'WON_TODAY' ? COPY.wonPrize : game.status === 'GONE_TODAY' ? COPY.gonePrize : game.status === 'PLAYED_TODAY' ? COPY.playedPrize : COPY.prize }),
              el('strong', { textContent: game.rewardTitle }),
            ),
            index === 0 && best !== null ? stat(COPY.bestToday, best) : null,
          ),
          // A round the server would refuse is never offered.
          ...(game.status === 'OPEN'
            ? [button(COPY.play(game.name), () => void play(game))]
            : [el('p', { className: 'how', textContent: game.status === 'PLAYED_TODAY' ? COPY.triesTomorrow : COPY.tomorrow })]),
        ),
      );
      const open = playable.some((game) => game.status === 'OPEN');
      const title = open ? lines.hello || COPY.ready : playable.some((game) => game.status === 'WON_TODAY') ? COPY.wonTitle : playable.some((game) => game.status === 'PLAYED_TODAY') ? COPY.playedTitle : COPY.goneTitle;
      screen('picker', header(), mascot('welcome'), el('h1', { textContent: title }), mine, ...cards, legalLine());
      // Fetched while the player reads, so a tap on Play starts at once. A failure here shows up again on the tap.
      if (open) for (const game of playable) void GAME_REGISTRY[game.id]?.().catch(() => undefined);
    }
  }

  /** Signed in, but the account waits for deletion: restore it or sign out. */
  function restoreScreen(deletionDate: string | null): void {
    const error = el('p', { className: 'error', role: 'alert' });
    const date = deletionDate === null ? null : longDate(deletionDate);
    const restore = button(COPY.restore, () => void act(restore, '/v1/privacy/restore'));
    const leave = button(COPY.signOut, () => void act(leave, '/v1/auth/logout'), 'button-link');

    async function act(control: HTMLButtonElement, path: string): Promise<void> {
      error.textContent = '';
      control.disabled = true;
      try {
        await call(path, okResponseSchema, {});
      } catch (failure) {
        error.textContent = messageOf(failure);
        control.disabled = false;
        return;
      }
      reload();
    }

    screen(
      'deletion-pending',
      header(),
      el('h1', { textContent: COPY.restoreTitle }),
      el('p', { textContent: COPY.restoreText(date) }),
      error,
      restore,
      leave,
    );
  }

  function problem(error: unknown): void {
    if (error instanceof ApiError && error.code === 'ACCOUNT_DELETION_PENDING') {
      reload();
      return;
    }
    if (error instanceof ApiError && (error.code === 'UNAUTHENTICATED' || error.code === 'CONSENT_REQUIRED')) {
      cafe.visitor = error.code === 'UNAUTHENTICATED' ? 'SIGNED_OUT' : 'NEEDS_CONSENT';
      home();
      return;
    }
    screen('round-refused', header(), el('h1', { textContent: COPY.refused }), el('p', { role: 'alert', textContent: messageOf(error) }), button(COPY.back, reload));
  }

  async function play(game: PlayableGame): Promise<void> {
    screen('loading', header(), el('p', { className: 'loading', textContent: COPY.loading }));
    let handle: GameHandle;
    try {
      const load = GAME_REGISTRY[game.id];
      if (!load) return;
      const module = await load();
      const session = await call('/v1/play/sessions/start', startSessionResponseSchema, { slug, gameId: game.id });
      // Ready before a win, so the voucher appears without a wait.
      void import('./voucher').catch(() => undefined);
      const host = el('div', { className: 'game' });
      // Icons on the awning; the words stay as their accessible names.
      const mute = button('', () => {
        setMuted(!isMuted());
        label();
      }, 'icon-button');
      const label = () => {
        mute.textContent = isMuted() ? COPY.soundOff : COPY.soundOn;
        mute.classList.toggle('muted', isMuted());
      };
      label();
      const back = button(COPY.back, () => {
        handle.destroy();
        reload();
      }, 'icon-button back');
      screen('playing', header(back, mute), host);
      handle = module.mount(host, {
        seed: session.seed,
        config: session.config,
        accent: cafe.accent,
        reward: game.rewardTitle,
        muted: isMuted(),
        flavour: cafe.flavour,
        onFinish: (telemetry) => {
          handle.destroy();
          // Shown on a losing result. The server alone decides who won.
          const winScore = winScoreFor(perfectPourConfigSchema.parse(session.config));
          void submit(game, winScore, session.sessionToken, telemetry);
        },
      });
    } catch (error) {
      problem(error);
    }
  }

  /** Send the round, waiting longer after each network failure. The server answers a repeat with the same result. */
  async function submit(game: PlayableGame, winScore: number, sessionToken: string, telemetry: unknown): Promise<void> {
    screen('submitting', header(), el('p', { className: 'loading', textContent: COPY.checking }));
    for (let attempt = 0; ; attempt += 1) {
      try {
        await result(game, winScore, await call('/v1/play/sessions/complete', roundResultSchema, { sessionToken, telemetry }));
        return;
      } catch (error) {
        const offline = error instanceof ApiError && error.code === 'NETWORK';
        const delay = RETRY_DELAYS_MS[attempt];
        if (offline && delay !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        if (offline) {
          screen(
            'submit-failed',
            header(),
            el('h1', { textContent: COPY.waiting }),
            el('p', { textContent: messageOf(error) }),
            button(COPY.sendAgain, () => void submit(game, winScore, sessionToken, telemetry)),
          );
          return;
        }
        problem(error);
        return;
      }
    }
  }

  async function result(game: PlayableGame, winScore: number, round: RoundResult): Promise<void> {
    cafe.highScoreToday = round.highScoreToday;
    if (round.outcome === 'WIN') {
      // Back goes home, not to this voucher again; the page is read anew because the win changed what is on offer.
      await openVoucher(round.voucher, () => void openCafe(root, slug, true));
      return;
    }
    const soldOut = round.outcome === 'SOLD_OUT';
    const cheer = soldOut ? '' : round.nearMiss ? lines.close : lines.lost;
    const done = round.outcome === 'SOLD_OUT' || !round.canRetry;
    screen(
      soldOut ? 'sold-out' : 'lost',
      header(),
      el('h1', { textContent: soldOut ? COPY.soldOut : cheer || (round.nearMiss ? COPY.close : COPY.notThisTime) }),
      mascot('pour'),
      el(
        'section',
        { className: 'score' },
        el('strong', { textContent: String(round.score) }),
        el('small', { textContent: COPY.average }),
        soldOut ? null : meter(round.score, winScore),
        soldOut || round.score >= winScore ? null : el('p', { textContent: COPY.short(winScore - round.score, game.rewardTitle) }),
      ),
      done ? el('p', { className: 'how', textContent: COPY.comeBack }) : null,
      done ? button(COPY.back, reload) : button(COPY.playAgain, () => void play(game), 'button-primary again'),
      // The cafe's own message: not a prize, so it is named as theirs and sits below the way to play.
      round.outcome === 'LOSS' && round.consolationText !== null
        ? el('aside', { className: 'consolation' }, el('small', { textContent: COPY.offerFrom(cafe.name) }), el('p', { textContent: round.consolationText }))
        : null,
    );
  }
}
