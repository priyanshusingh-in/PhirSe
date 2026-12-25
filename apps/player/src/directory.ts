// The home page: cafes to play at (spec 8.5). Its own chunk, so a game never downloads it.
import {
  directoryResponseSchema,
  okResponseSchema,
  playerSessionSchema,
  textOnAccent,
  type CafeCard,
  type DirectoryResponse,
} from '@phirse/shared';
import { button, el, messageOf, show } from './dom';
import { API_BASE, call } from './request';

const TYPING_PAUSE_MS = 300;

export function openDirectory(root: HTMLElement): void {
  let signedIn = false;
  // After "Login": the customer picks a cafe first, because a code is always sent for one cafe.
  let choosing = false;
  let page = 1;
  let latest = 0;
  let typing: number | undefined;
  let cafes: CafeCard[] = [];
  let hasMore = false;

  const account = el('button', { type: 'button', className: 'button-link account', hidden: true });
  const header = el('header', { className: 'top-bar' }, el('span', { className: 'wordmark', textContent: 'PhirSe' }), account);
  const heading = el('h1');
  const note = el('p');
  const search = el('input', { id: 'search', type: 'search', maxLength: 60, autocomplete: 'off' });
  const city = el('select', { id: 'city' }, el('option', { value: '', textContent: 'All cities' }));
  const status = el('p', { className: 'loading', role: 'status' });
  const list = el('div');
  const more = button('Show more cafes', () => void load(page + 1));

  function draw(): void {
    account.textContent = signedIn ? 'Log out' : choosing ? 'Cancel' : 'Login';
    account.hidden = false;
    heading.textContent = choosing ? 'Choose your cafe' : 'Cafes to play at';
    note.textContent = choosing ? 'We send your code on behalf of one cafe. Pick the one you are at.' : '';
    list.replaceChildren(...cafes.map(card));
    more.hidden = !hasMore;
  }

  function card(cafe: CafeCard): HTMLElement {
    const name = el('h2', { className: 'cafe-head', textContent: cafe.name });
    name.style.background = cafe.accent;
    name.style.color = textOnAccent(cafe.accent);
    const address = [cafe.address, cafe.area, cafe.city].filter(Boolean).join(', ');
    // The link is built here from the address; an owner-supplied address is never used as a link.
    const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${cafe.name}, ${address}`)}`;
    const link = el('a', { className: 'button-primary', href: `/${cafe.slug}`, textContent: choosing ? 'Sign in here' : 'Play here' });
    return el(
      'article',
      { className: 'card' },
      name,
      cafe.imagePath === null ? null : el('img', { className: 'cafe-photo', src: `${API_BASE}${cafe.imagePath}`, alt: '', loading: 'lazy' }),
      el('p', { textContent: address }),
      el('p', {}, el('a', { href: map, target: '_blank', rel: 'noopener', textContent: 'Open map' })),
      cafe.rewardTitle === null ? null : el('p', { textContent: `Win: ${cafe.rewardTitle}` }),
      cafe.isOpen ? link : el('p', { className: 'loading', textContent: 'Not playing right now' }),
    );
  }

  /** `page` moves on only when the answer is in, so a failed or repeated tap skips nothing. */
  async function load(wanted: number): Promise<void> {
    latest += 1;
    const request = latest;
    const query = new URLSearchParams({ search: search.value.trim(), page: String(wanted) });
    if (city.value !== '') query.set('city', city.value);
    status.textContent = 'Loading';
    more.disabled = true;
    let answer: DirectoryResponse;
    try {
      answer = await call(`/v1/play/cafes?${query.toString()}`, directoryResponseSchema);
    } catch (error) {
      if (request !== latest) return;
      more.disabled = false;
      status.replaceChildren(`${messageOf(error)} `, button('Try again', () => void load(wanted), 'button-link'));
      return;
    }
    // A slower answer to an earlier search is dropped.
    if (request !== latest) return;
    more.disabled = false;
    page = wanted;
    cafes = wanted === 1 ? answer.cafes : [...cafes, ...answer.cafes];
    hasMore = answer.hasMore;
    if (city.options.length === 1) {
      city.append(...answer.cities.map(({ id, name }) => el('option', { value: id, textContent: name })));
    }
    status.textContent = cafes.length === 0 ? 'No cafe matches yet.' : '';
    draw();
  }

  const restart = () => void load(1);
  search.oninput = () => {
    window.clearTimeout(typing);
    typing = window.setTimeout(restart, TYPING_PAUSE_MS);
  };
  city.onchange = restart;
  account.onclick = () => {
    if (!signedIn) {
      choosing = !choosing;
      draw();
      return;
    }
    void call('/v1/play/auth/logout', okResponseSchema, {}).then(
      () => {
        signedIn = false;
        draw();
      },
      (error: unknown) => {
        status.textContent = messageOf(error);
      },
    );
  };

  show(
    root,
    'directory',
    header,
    heading,
    note,
    el('label', { htmlFor: 'search', textContent: 'Search by cafe name' }),
    search,
    el('label', { htmlFor: 'city', textContent: 'City' }),
    city,
    list,
    status,
    more,
    el('p', {}, el('a', { href: '/privacy', textContent: 'Privacy' })),
  );
  draw();
  account.hidden = true;
  void call('/v1/play/auth/session', playerSessionSchema).then(
    (session) => {
      signedIn = session.signedIn;
      draw();
    },
    () => {
      draw();
    },
  );
  void load(1);
}
