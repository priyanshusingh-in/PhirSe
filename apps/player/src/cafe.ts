import {
  cafePageSchema,
  okResponseSchema,
  type ConsentLanguage,
  roundResultSchema,
  startSessionResponseSchema,
  textOnAccent,
  type CafePage,
  type GameHandle,
  type GameModule,
  type PlayableGame,
  type RoundResult,
} from '@phirse/shared';
import { button, el, longDate, messageOf, show } from './dom';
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

const EN = {
  noCafe: 'No cafe at this address',
  scanAgain: 'Scan the QR code at your cafe again.',
  unreachable: 'We could not reach PhirSe',
  tryAgain: 'Try again',
  closed: 'Not playing right now',
  askStaff: 'Ask the staff, or come back later.',
  ready: 'Ready to play?',
  bestToday: (score: string) => `Today's best score: ${score}`,
  win: (reward: string) => `Win: ${reward}`,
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
  close: 'So close',
  notThisTime: 'Not this time',
  back: 'Back',
  playAgain: 'Play again',
  result: (score: string, best: string) => `You scored ${score}. Today's best: ${best}.`,
  privacy: 'Privacy',
};

const COPY: Record<'en' | 'hi', typeof EN> = {
  en: EN,
  hi: {
    noCafe: 'इस पते पर कोई कैफ़े नहीं है',
    scanAgain: 'अपने कैफ़े का QR कोड फिर से स्कैन करें।',
    unreachable: 'PhirSe तक नहीं पहुँच सके',
    tryAgain: 'फिर से कोशिश करें',
    closed: 'अभी नहीं खेल रहे',
    askStaff: 'स्टाफ़ से पूछें, या बाद में फिर आएँ।',
    ready: 'खेलने के लिए तैयार हैं?',
    bestToday: (score) => `आज का सबसे अच्छा स्कोर: ${score}`,
    win: (reward) => `जीतें: ${reward}`,
    play: (name) => `${name} खेलें`,
    restoreTitle: 'आपका खाता हटाने के लिए तय है',
    restoreText: (date) =>
      date === null ? 'आपका खाता हटा दिया जाएगा। क्या इसे वापस लाना है?' : `आपका खाता ${date} को हटा दिया जाएगा। क्या इसे वापस लाना है?`,
    restore: 'वापस लाएँ',
    signOut: 'साइन आउट',
    loading: 'लोड हो रहा है',
    soundOn: 'आवाज़ चालू',
    soundOff: 'आवाज़ बंद',
    checking: 'आपका स्कोर जाँचा जा रहा है',
    waiting: 'आपका स्कोर रुका हुआ है',
    sendAgain: 'फिर से भेजें',
    soldOut: 'आज के इनाम खत्म हो गए',
    close: 'बस थोड़ा सा रह गया',
    notThisTime: 'इस बार नहीं',
    back: 'वापस',
    playAgain: 'फिर से खेलें',
    result: (score, best) => `आपका स्कोर ${score} है। आज का सबसे अच्छा स्कोर: ${best}।`,
    privacy: 'गोपनीयता',
  },
};

/** Everything at `/<cafe-slug>`. One screen at a time. */
export async function openCafe(root: HTMLElement, slug: string): Promise<void> {
  const signInFailed = takeSignInFailed();
  // Until the customer chooses, the cafe's language is used (set once the cafe page has loaded).
  let language: ConsentLanguage = chosenLanguage();
  let copy = COPY[language];
  // `show` resets the language to English, so each screen here sets the player's language after drawing.
  const screen = (name: string, head: Node | null, ...children: (Node | string | null)[]): void => {
    show(root, name, head, ...children);
    document.documentElement.lang = language;
  };
  let cafe: CafePage;
  try {
    cafe = await call(`/v1/play/tenants/${encodeURIComponent(slug)}`, cafePageSchema);
  } catch (error) {
    const missing = error instanceof ApiError && error.code === 'NOT_FOUND';
    screen(
      missing ? 'not-found' : 'unavailable',
      null,
      el('h1', { textContent: missing ? copy.noCafe : copy.unreachable }),
      el('p', { textContent: missing ? copy.scanAgain : messageOf(error) }),
      missing ? null : button(copy.tryAgain, () => void openCafe(root, slug)),
    );
    return;
  }
  language = chosenLanguage(cafe.language);
  copy = COPY[language];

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
    // After a used or ended voucher the page is read again, so a player's next voucher shows.
    const later = () => {
      cafe.voucher = null;
      home();
    };
    showVoucher(root, cafe.voucher, header, later, reload);
    return;
  }
  home();

  function home(): void {
    if (cafe.visitor === 'DELETION_PENDING') {
      restoreScreen(cafe.deletionDate);
    } else if (!cafe.isOpen || playable.length === 0) {
      screen('cafe-closed', header(), el('h1', { textContent: copy.closed }), el('p', { textContent: copy.askStaff }));
    } else if (cafe.visitor === 'SIGNED_OUT') {
      signIn(root, header, signInFailed, language);
    } else if (cafe.visitor === 'NEEDS_CONSENT') {
      askConsent(root, cafe, header, reload, language);
    } else {
      const high = cafe.highScoreToday === null ? null : el('p', { className: 'pill', textContent: copy.bestToday(String(cafe.highScoreToday)) });
      const cards = playable.map((game) =>
        el(
          'section',
          { className: 'card' },
          el('h2', { textContent: game.name }),
          el('p', { textContent: game.description }),
          el('p', { textContent: copy.win(game.rewardTitle) }),
          button(copy.play(game.name), () => void play(game)),
        ),
      );
      const privacy = el('p', {}, el('a', { href: '/privacy', textContent: copy.privacy }));
      screen('picker', header(), el('h1', { textContent: copy.ready }), high, ...cards, privacy);
    }
  }

  /** Signed in, but the account waits for deletion: restore it or sign out. */
  function restoreScreen(deletionDate: string | null): void {
    const error = el('p', { className: 'error', role: 'alert' });
    const date = deletionDate === null ? null : longDate(deletionDate, language === 'hi' ? 'hi-IN' : 'en-IN');
    const restore = button(copy.restore, () => void act(restore, '/v1/privacy/restore'));
    const leave = button(copy.signOut, () => void act(leave, '/v1/auth/logout'), 'button-link');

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
      el('h1', { textContent: copy.restoreTitle }),
      el('p', { textContent: copy.restoreText(date) }),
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
    screen('round-refused', header(), el('h1', { textContent: copy.notThisTime }), el('p', { role: 'alert', textContent: messageOf(error) }), button(copy.back, reload));
  }

  async function play(game: PlayableGame): Promise<void> {
    screen('loading', header(), el('p', { className: 'loading', textContent: copy.loading }));
    let handle: GameHandle;
    try {
      const load = GAME_REGISTRY[game.id];
      if (!load) return;
      const module = await load();
      const session = await call('/v1/play/sessions/start', startSessionResponseSchema, { slug, gameId: game.id });
      const host = el('div', { className: 'game' });
      const mute = button(isMuted() ? copy.soundOff : copy.soundOn, () => {
        setMuted(!isMuted());
        mute.textContent = isMuted() ? copy.soundOff : copy.soundOn;
      }, 'button-link');
      const back = button(copy.back, () => {
        handle.destroy();
        reload();
      }, 'button-link');
      screen('playing', header(), mute, host, back);
      handle = module.mount(host, {
        seed: session.seed,
        config: session.config,
        accent: cafe.accent,
        muted: isMuted(),
        language,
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
    screen('submitting', header(), el('p', { className: 'loading', textContent: copy.checking }));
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
          screen(
            'submit-failed',
            header(),
            el('h1', { textContent: copy.waiting }),
            el('p', { textContent: messageOf(error) }),
            button(copy.sendAgain, () => void submit(game, sessionToken, telemetry)),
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
    screen(
      soldOut ? 'sold-out' : 'lost',
      header(),
      el('h1', { textContent: soldOut ? copy.soldOut : round.nearMiss ? copy.close : copy.notThisTime }),
      el('p', { textContent: copy.result(String(round.score), String(round.highScoreToday)) }),
      round.outcome === 'LOSS' && round.consolationText !== null ? el('p', { textContent: round.consolationText }) : null,
      soldOut ? button(copy.back, reload) : button(copy.playAgain, () => void play(game)),
    );
  }
}
