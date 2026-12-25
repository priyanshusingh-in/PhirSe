import './styles.css';
import { loadStatus } from './api';
import { render } from './render';
import type { PlayerState } from './state';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Missing #app root element');
}
const root: HTMLElement = app;

function show(state: PlayerState): void {
  render(root, state, retry);
  // Live, and the address names a cafe: that part is its own chunk.
  const slug = location.pathname.split('/')[1] ?? '';
  if (state.kind === 'live' && slug !== '') {
    void import('./cafe').then(({ openCafe }) => openCafe(root, slug));
  }
}

async function retry(): Promise<void> {
  show({ kind: 'loading' });
  show(await loadStatus());
}

show({ kind: 'loading' });
void loadStatus().then(show);
