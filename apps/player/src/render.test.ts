import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from './render';
import type { PlayerState } from './state';

let root: HTMLDivElement;

beforeEach(() => {
  root = document.createElement('div');
  document.body.replaceChildren(root);
});

afterEach(() => {
  document.body.replaceChildren();
});

const noRetry = () => Promise.resolve();

const comingSoonState: PlayerState = {
  kind: 'coming-soon',
  headline: 'Launching shortly',
  subtext: 'PhirSe is almost ready.',
  supportEmail: 'help@example.com',
};

function screenFor(state: PlayerState): HTMLElement {
  render(root, state, noRetry);
  const screens = root.querySelectorAll<HTMLElement>('[data-screen]');
  expect(screens).toHaveLength(1);
  const screen = screens[0];
  if (!screen) {
    throw new Error('Missing screen');
  }
  return screen;
}

describe('render', () => {
  it.each<[string, PlayerState]>([
    ['loading', { kind: 'loading' }],
    ['coming-soon', comingSoonState],
    ['live', { kind: 'live' }],
    ['unavailable', { kind: 'unavailable' }],
  ])('draws exactly one %s screen', (kind, state) => {
    expect(screenFor(state).dataset.screen).toBe(kind);
  });

  it('shows injected markup as text and creates no elements from it', () => {
    screenFor({
      kind: 'coming-soon',
      headline: '<img src=x onerror=alert(1)>',
      subtext: '<script>alert(1)</script>',
      supportEmail: 'help@example.com',
    });

    expect(root.querySelector('h1')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(root.querySelector('.subtext')?.textContent).toBe('<script>alert(1)</script>');
    expect(root.querySelector('img[src="x"]')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
  });

  it('links to support with a mailto address', () => {
    screenFor(comingSoonState);

    const link = root.querySelector('a');
    expect(link?.getAttribute('href')).toBe('mailto:help@example.com');
  });

  it('has one main, one h1 and no placeholder links on the coming-soon screen', () => {
    screenFor(comingSoonState);

    expect(root.querySelectorAll('main')).toHaveLength(1);
    expect(root.querySelectorAll('h1')).toHaveLength(1);

    const links = [...root.querySelectorAll('a')];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const href = link.getAttribute('href');
      expect(href).not.toBeNull();
      expect(href).not.toBe('');
      expect(href).not.toBe('#');
    }
  });

  it('calls onRetry once per click and is disabled while busy', async () => {
    let finish: (() => void) | undefined;
    const onRetry = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    render(root, { kind: 'unavailable' }, onRetry);
    const button = root.querySelector('button');
    if (!button) {
      throw new Error('Missing retry button');
    }

    button.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Trying again');

    button.click();
    expect(onRetry).toHaveBeenCalledTimes(1);

    finish?.();
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    expect(button.textContent).toBe('Try again');
  });
});
