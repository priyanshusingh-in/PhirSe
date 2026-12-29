// The home page: cafes to play at (spec 8.5). Its own chunk, so a game never downloads it.
// Customers sign in with Google at the cafe they are at, so this page only shows and ends a session.
import {
  accountStatusSchema,
  directoryResponseSchema,
  okResponseSchema,
  textOnAccent,
  type CafeCard,
  type DirectoryResponse,
} from '@phirse/shared';
import { button, el, legalLine, messageOf, show } from './dom';
import { API_BASE, call } from './request';

const TYPING_PAUSE_MS = 300;

export function openDirectory(root: HTMLElement): void {
  let signedIn = false;
  let page = 1;
  let latest = 0;
  let typing: number | undefined;
  let cafes: CafeCard[] = [];
  let hasMore = false;

  const account = el('button', { type: 'button', className: 'button-link account', textContent: 'Log out', hidden: true });
  const header = el('header', { className: 'top-bar' }, el('span', { className: 'wordmark', textContent: 'PhirSe' }), account);
  const search = el('input', { id: 'search', type: 'search', maxLength: 60, autocomplete: 'off' });
  const city = el('select', { id: 'city' }, el('option', { value: '', textContent: 'All cities' }));
  const status = el('p', { className: 'loading', role: 'status' });
  const list = el('div', { className: 'cafes' });
  const filters = el(
    'div',
    { className: 'filters' },
    el('div', {}, el('label', { htmlFor: 'search', textContent: 'Search by cafe name' }), search),
    el('div', {}, el('label', { htmlFor: 'city', textContent: 'City' }), city),
  );
  const empty = el(
    'section',
    { className: 'empty', hidden: true },
    el('img', { className: 'mascot', src: '/art/chotu-welcome.webp', alt: '' }),
    el('h2', { textContent: 'No cafes listed yet' }),
    el('p', { textContent: 'At a cafe? Scan its QR code to play.' }),
  );
  const more = button('Show more cafes', () => void load(page + 1));

  function draw(): void {
    account.hidden = !signedIn;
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
    const link = el('a', { className: 'button-primary', href: `/${cafe.slug}`, textContent: 'Play here' });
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
    // Nothing listed at all is not a failed search: there is nothing to filter yet.
    const nothingListed = cafes.length === 0 && search.value.trim() === '' && city.value === '';
    empty.hidden = !nothingListed;
    filters.hidden = nothingListed;
    status.textContent = cafes.length === 0 && !nothingListed ? 'No cafe matches yet.' : '';
    draw();
  }

  const restart = () => void load(1);
  search.oninput = () => {
    window.clearTimeout(typing);
    typing = window.setTimeout(restart, TYPING_PAUSE_MS);
  };
  city.onchange = restart;
  account.onclick = () => {
    void call('/v1/auth/logout', okResponseSchema, {}).then(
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
    el('h1', { textContent: 'Cafes to play at' }),
    el('p', { textContent: 'Scan at your cafe, pour the perfect chai, win a reward.' }),
    filters,
    empty,
    list,
    status,
    more,
    legalLine(),
  );
  draw();
  void call('/v1/auth/session', accountStatusSchema).then(
    (session) => {
      signedIn = session.state !== 'SIGNED_OUT';
      draw();
    },
    () => {
      draw();
    },
  );
  void load(1);
}
