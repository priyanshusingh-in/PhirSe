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
}

async function retry(): Promise<void> {
  show({ kind: 'loading' });
  show(await loadStatus());
}

show({ kind: 'loading' });
void loadStatus().then(show);
