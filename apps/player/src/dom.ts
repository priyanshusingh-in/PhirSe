type Child = Node | string | null;

/** `document.createElement` with properties and children. Text is always set as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child): child is Node | string => child !== null));
  return node;
}

/** Replace the page with one screen under the wordmark, or under the cafe's name in its own colour. */
export function show(root: HTMLElement, name: string, header: Node | null, ...children: Child[]): void {
  // Each screen sets its own language after this call (Hindi screens do); everything else is English.
  document.documentElement.lang = 'en';
  const bar = header ?? el('header', { className: 'top-bar' }, el('span', { className: 'wordmark', textContent: 'PhirSe' }));
  const main = el('main', {}, ...children);
  const screen = el('div', { className: 'screen' }, bar, main);
  screen.dataset.screen = name;
  root.replaceChildren(screen);
}

export function button(text: string, onClick: () => void, className = 'button-primary'): HTMLButtonElement {
  return el('button', { type: 'button', className, textContent: text, onclick: onClick });
}

/** One plain line of small type at the foot of a screen, with the legal pages linked in it. */
export const legalLine = (lead = ''): HTMLElement =>
  el(
    'p',
    { className: 'legal' },
    lead,
    el('a', { href: '/terms', textContent: 'Terms' }),
    ' and ',
    el('a', { href: '/privacy', textContent: 'Privacy Policy' }),
  );

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.';

/** A `YYYY-MM-DD` day (India time) written out, for example "24 January 2027". */
export function longDate(day: string, locale: 'en-IN' | 'hi-IN' = 'en-IN'): string {
  return new Date(`${day}T00:00:00+05:30`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}
