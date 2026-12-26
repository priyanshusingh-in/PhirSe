import type { PlayerState } from './state';

type RetryHandler = () => Promise<unknown>;

export function render(root: HTMLElement, state: PlayerState, onRetry: RetryHandler): void {
  root.replaceChildren();
  const screen = document.createElement('div');
  screen.className = 'screen';
  screen.dataset.screen = state.kind;
  screen.append(topBar(), screenBody(state, onRetry));
  root.append(screen);
}

function topBar(): HTMLElement {
  const header = document.createElement('header');
  header.className = 'top-bar';
  const wordmark = document.createElement('span');
  wordmark.className = 'wordmark';
  wordmark.textContent = 'PhirSe';
  header.append(wordmark);
  return header;
}

function screenBody(state: PlayerState, onRetry: RetryHandler): HTMLElement {
  const main = document.createElement('main');

  switch (state.kind) {
    case 'loading': {
      const text = document.createElement('p');
      text.className = 'loading';
      text.textContent = 'Loading';
      main.append(text);
      break;
    }

    case 'coming-soon': {
      const mascot = document.createElement('img');
      mascot.className = 'mascot';
      mascot.src = '/art/chotu-welcome.webp';
      mascot.alt = '';
      mascot.width = 256;
      mascot.height = 400;

      const headline = document.createElement('h1');
      headline.textContent = state.headline;

      const subtext = document.createElement('p');
      subtext.className = 'subtext';
      subtext.textContent = state.subtext;

      const support = document.createElement('p');
      const supportLink = document.createElement('a');
      supportLink.href = `mailto:${state.supportEmail}`;
      supportLink.textContent = 'Write to support';
      support.append(supportLink);

      const privacy = document.createElement('p');
      const privacyLink = document.createElement('a');
      privacyLink.href = '/privacy';
      privacyLink.textContent = 'Privacy';
      privacy.append(privacyLink);

      main.append(mascot, headline, subtext, support, privacy);
      break;
    }

    case 'live': {
      const headline = document.createElement('h1');
      headline.textContent = 'Welcome to PhirSe';

      const text = document.createElement('p');
      text.textContent = 'Scan the QR code at your cafe to start playing.';

      main.append(headline, text);
      break;
    }

    case 'unavailable': {
      const headline = document.createElement('h1');
      headline.textContent = 'We could not reach PhirSe';

      const text = document.createElement('p');
      text.textContent = 'Check your connection and try again.';

      main.append(headline, text, retryButton(onRetry));
      break;
    }
  }

  return main;
}

function retryButton(onRetry: RetryHandler): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button-primary';
  button.textContent = 'Try again';

  let busy = false;
  button.addEventListener('click', () => {
    if (busy) {
      return;
    }
    busy = true;
    button.disabled = true;
    button.textContent = 'Trying again';
    void onRetry().then(
      () => {
        reset();
      },
      () => {
        reset();
      },
    );
  });

  function reset(): void {
    busy = false;
    button.disabled = false;
    button.textContent = 'Try again';
  }

  return button;
}
