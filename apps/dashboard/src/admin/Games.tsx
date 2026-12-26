import { useCallback, useEffect, useRef, useState } from 'react';
import { gamesListResponseSchema, type Game } from '@phirse/shared';

import { cardClass, pageTitleClass, secondaryButtonClass } from '../shared/ui';
import { GamePanel } from './GamePanel';
import { RegisterGame } from './RegisterGame';
import { useAdminRequest } from './session';

type LoadState = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; games: Game[] };

const UNREACHABLE = 'Could not reach PhirSe. Check your connection and try again.';

export function Games() {
  const request = useAdminRequest();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const mounted = useRef(true);
  /** Number of the newest list request; an older answer must not overwrite a newer one. */
  const newest = useRef(0);

  // Depends on `request` only: anything that changes with the data would ask again for ever.
  const load = useCallback(async () => {
    const run = ++newest.current;
    setBusy(true);
    try {
      const body = await request('/games', {}, gamesListResponseSchema);
      if (!mounted.current || run !== newest.current) return;
      setState({ kind: 'ready', games: body.games });
      setReloadFailed(false);
    } catch {
      if (!mounted.current || run !== newest.current) return;
      // A failed reload after a change keeps the page; only a failed first load replaces it.
      setState((current) => (current.kind === 'ready' ? current : { kind: 'failed' }));
      setReloadFailed(true);
    }
    setBusy(false);
  }, [request]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  /** Show what the server just answered, then read the list again. */
  function keep(game: Game) {
    if (!mounted.current) return;
    setState((current) => {
      if (current.kind !== 'ready') return current;
      const known = current.games.some((other) => other.id === game.id);
      const games = known
        ? current.games.map((other) => (other.id === game.id ? game : other))
        : [...current.games, game];
      return { kind: 'ready', games };
    });
    void load();
  }

  const retry = (
    <button
      className={`mt-4 ${secondaryButtonClass}`}
      disabled={busy}
      onClick={() => {
        void load();
      }}
      type="button"
    >
      {busy ? 'Trying again' : 'Try again'}
    </button>
  );

  return (
    <div data-screen={state.kind}>
      <h1 className={pageTitleClass}>Game catalog</h1>
      <p className="mt-2 text-ink-muted">A game can only be turned on once its module is in the player app.</p>

      {state.kind === 'loading' && <p className="mt-2 text-ink-muted">Loading</p>}

      {state.kind === 'failed' && (
        <section className={`mt-4 max-w-xl ${cardClass}`}>
          <p className="text-ink-muted">{UNREACHABLE}</p>
          {retry}
        </section>
      )}

      {state.kind === 'ready' && (
        <div className="mt-4 space-y-4">
          {reloadFailed && (
            <section className={`max-w-xl ${cardClass}`}>
              <p className="text-sm text-danger" role="alert">
                {UNREACHABLE}
              </p>
              {retry}
            </section>
          )}
          {state.games.map((game) => (
            <GamePanel game={game} key={game.id} onSaved={keep} />
          ))}
          <RegisterGame onRegistered={keep} />
        </div>
      )}
    </div>
  );
}
