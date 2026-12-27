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
  if (state.kind !== 'live') return;
  // Once live, the address decides: the list of cafes, or one cafe. Each is its own chunk.
  const slug = location.pathname.split('/')[1] ?? '';
  if (slug === '') {
    void import('./directory').then(({ openDirectory }) => {
      openDirectory(root);
    });
  } else void import('./cafe').then(({ openCafe }) => openCafe(root, slug));
}

async function retry(): Promise<void> {
  show({ kind: 'loading' });
  show(await loadStatus());
}

// The worker caches nothing and only answers an offline page load with a notice (public/sw.js).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js');
  });
}

// The legal pages work while the platform is closed, so they do not wait for the status.
const page = location.pathname.split('/')[1];
if (page === 'privacy') {
  void import('./privacy').then(({ openPrivacy }) => {
    openPrivacy(root);
  });
} else if (page === 'terms') {
  void import('./terms').then(({ openTerms }) => {
    openTerms(root);
  });
} else {
  show({ kind: 'loading' });
  void loadStatus().then(show);
}
