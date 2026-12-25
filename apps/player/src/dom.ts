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
  const bar = header ?? el('header', { className: 'top-bar' }, el('span', { className: 'wordmark', textContent: 'PhirSe' }));
  const main = el('main', {}, ...children);
  const screen = el('div', { className: 'screen' }, bar, main);
  screen.dataset.screen = name;
  root.replaceChildren(screen);
}

export function button(text: string, onClick: () => void, className = 'button-primary'): HTMLButtonElement {
  return el('button', { type: 'button', className, textContent: text, onclick: onClick });
}

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.';
