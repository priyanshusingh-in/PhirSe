// `/terms`: the terms for players. The terms for cafes are on the dashboard.
import { el, show } from './dom';

const SECTIONS: readonly (readonly [heading: string, body: string])[] = [
  ['Who can play', 'You must be 18 or older. Playing is free.'],
  ['Winning', "You win by reaching the winning score shown in the game. Our server checks every score. Each cafe limits how often one person can win and how many rewards it gives in a day."],
  ['Rewards', 'The cafe gives the reward and is responsible for it. A voucher can be used once, at that cafe, until the end of the date shown on it. It cannot be exchanged for cash.'],
  ['Fair play', 'Do not cheat or automate the game. We may refuse a reward or close an account that does.'],
  ['Service', 'We work to keep PhirSe running but cannot promise that it will never be interrupted.'],
  ['Changes and law', 'We may change these terms and will publish the new text on this page. The laws of India apply.'],
];

export function openTerms(root: HTMLElement): void {
  show(
    root,
    'terms',
    null,
    el('h1', { textContent: 'Terms' }),
    el('p', { textContent: 'These terms apply to people who play on PhirSe. PhirSe is run by ByteFwd.' }),
    ...SECTIONS.map(([heading, body]) => el('section', {}, el('h2', { textContent: heading }), el('p', { textContent: body }))),
    el('p', {}, el('a', { href: '/privacy', textContent: 'Privacy and contact' })),
  );
}
