import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createGameRequestSchema,
  gamePatchSchema,
  gamesListResponseSchema,
  gameSchema,
  type Game,
} from '@phirse/shared';

import { AdminApiError } from './api';
import { ConfirmDialog } from './ConfirmDialog';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; games: Game[] };

const cardClass = 'rounded-md border border-border bg-surface p-6';
const headingClass = 'text-xl font-bold text-ink';
const labelClass = 'block text-sm font-semibold text-ink';
const inputClass =
  'mt-1 w-full min-h-11 rounded-md border border-control bg-surface px-3 py-2 text-base text-ink';
const textareaClass =
  'mt-1 w-full min-h-[164px] rounded-md border border-control bg-surface px-3 py-2 text-base text-ink font-mono';
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
const errorClass = 'mt-3 text-sm text-danger';

interface Patch {
  name?: string;
  description?: string;
  isActive?: boolean;
  defaultConfig?: unknown;
}

interface PanelState {
  name: string;
  description: string;
  configText: string;
  isActive: boolean;
  busy: boolean;
  error: string | null;
  status: string | null;
  dialogOpen: boolean;
  pendingPatch: Patch | null;
}

function emptyPanel(game: Game): PanelState {
  return {
    name: game.name,
    description: game.description,
    configText: JSON.stringify(game.defaultConfig, null, 2),
    isActive: game.isActive,
    busy: false,
    error: null,
    status: null,
    dialogOpen: false,
    pendingPatch: null,
  };
}

export function Games() {
  const request = useAdminRequest();
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [loadBusy, setLoadBusy] = useState(false);
  const [reloadError, setReloadError] = useState(false);
  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const [panels, setPanels] = useState<Map<string, PanelState>>(new Map());
  const [register, setRegister] = useState<{
    id: string;
    name: string;
    description: string;
    config: string;
    busy: boolean;
    error: string | null;
    status: string | null;
  }>({
    id: '',
    name: '',
    description: '',
    config: '',
    busy: false,
    error: null,
    status: null,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoadBusy(true);
    try {
      const body = await request('/games', {}, gamesListResponseSchema);
      if (mountedRef.current) {
        setReloadError(false);
        setLoadState({ kind: 'ready', games: body.games });
        const next = new Map<string, PanelState>();
        body.games.forEach((game) => {
          const existing = panels.get(game.id);
          next.set(game.id, {
            ...emptyPanel(game),
            busy: existing?.busy ?? false,
            error: existing?.error ?? null,
            status: existing?.status ?? null,
          });
        });
        setPanels(next);
      }
    } catch {
      if (mountedRef.current) {
        if (hasLoadedRef.current) {
          setReloadError(true);
        } else {
          setLoadState({ kind: 'failed' });
        }
      }
    } finally {
      if (mountedRef.current) setLoadBusy(false);
    }
  }, [panels, request]);

  useEffect(() => {
    void load();
  }, [load]);

  const ready = loadState.kind === 'ready' ? loadState.games : [];

  function panelFor(game: Game): PanelState {
    const existing = panels.get(game.id);
    if (existing !== undefined) return existing;
    return emptyPanel(game);
  }

  function setPanel(gameId: string, patch: Partial<PanelState>) {
    setPanels((current) => {
      const next = new Map(current);
      const existing = next.get(gameId);
      next.set(gameId, existing !== undefined ? { ...existing, ...patch } : { ...emptyPanelGame(), ...patch });
      return next;
    });
  }

  function emptyPanelGame(): PanelState {
    return {
      name: '',
      description: '',
      configText: '',
      isActive: false,
      busy: false,
      error: null,
      status: null,
      dialogOpen: false,
      pendingPatch: null,
    };
  }

  function configChanged(game: Game, text: string): boolean {
    return text !== JSON.stringify(game.defaultConfig, null, 2);
  }

  function buildPatch(game: Game, state: PanelState): Patch | null {
    const patch: Record<string, unknown> = {};
    if (state.name.trim() !== game.name) patch.name = state.name.trim();
    if (state.description !== game.description) patch.description = state.description;
    if (state.isActive !== game.isActive) patch.isActive = state.isActive;
    if (configChanged(game, state.configText)) {
      try {
        patch.defaultConfig = JSON.parse(state.configText);
      } catch {
        return null;
      }
    }
    if (Object.keys(patch).length === 0) return null;
    const parsed = gamePatchSchema.safeParse(patch);
    return parsed.success ? (parsed.data as Patch) : null;
  }

  function configError(game: Game, text: string): string | null {
    if (!configChanged(game, text)) return null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return 'The configuration must be a JSON object.';
      }
      return null;
    } catch {
      return 'The configuration must be a JSON object.';
    }
  }

  function handleSave(id: string) {
    setPanels((current) => {
      const next = new Map(current);
      const state = next.get(id);
      if (state === undefined || state.busy) return current;
      const game = ready.find((g) => g.id === id);
      if (game === undefined) return current;
      const configErr = configError(game, state.configText);
      if (configErr !== null) {
        next.set(id, { ...state, error: configErr });
        return next;
      }
      const patch = buildPatch(game, state);
      if (patch === null) {
        next.set(id, { ...state, error: 'Check the fields and try again.' });
        return next;
      }
      const switchChanged = patch.isActive !== undefined && patch.isActive !== game.isActive;
      if (switchChanged) {
        next.set(id, { ...state, pendingPatch: patch, dialogOpen: true, error: null });
        return next;
      }
      void doSave(id, patch);
      return next;
    });
  }

  async function doSave(id: string, patch: Patch) {
    setPanel(id, { busy: true, error: null, status: null, pendingPatch: null });
    try {
      await request(`/games/${id}`, { method: 'PATCH', body: patch }, gameSchema);
      if (!mountedRef.current) return;
      const updated = ready.find((g) => g.id === id);
      if (updated === undefined) return;
      setPanel(id, {
        busy: false,
        status: 'Saved.',
        name: updated.name,
        description: updated.description,
        configText: JSON.stringify(updated.defaultConfig, null, 2),
        isActive: updated.isActive,
        dialogOpen: false,
        pendingPatch: null,
      });
      await load();
    } catch (error) {
      if (!mountedRef.current) return;
      const notFound =
        error instanceof AdminApiError && error.code === 'NOT_FOUND';
      const message = notFound
        ? 'This game is gone. Reload the page.'
        : adminErrorText(error);
      setPanel(id, { busy: false, error: message });
    }
  }

  function handleConfirm(id: string) {
    setPanels((current) => {
      const next = new Map(current);
      const state = next.get(id);
      if (state === undefined || state.pendingPatch === null || state.busy) {
        return current;
      }
      const patch = state.pendingPatch;
      next.set(id, { ...state, dialogOpen: false });
      void doSave(id, patch);
      return next;
    });
  }

  function handleCancel(id: string) {
    setPanel(id, { dialogOpen: false });
  }

  function handleFieldChange(id: string, field: keyof PanelState, value: unknown) {
    setPanel(id, { [field]: value });
  }

  const registerIdPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

  function handleRegisterFieldChange(
    field: 'id' | 'name' | 'description' | 'config',
    value: string,
  ) {
    setRegister((current) => ({ ...current, [field]: value, error: null, status: null }));
  }

  async function handleRegisterSubmit() {
    if (register.busy) return;
    setRegister((current) => ({ ...current, error: null, status: null }));
    const trimmedId = register.id.trim();
    const trimmedName = register.name.trim();
    if (!registerIdPattern.test(trimmedId) || trimmedName === '') {
      setRegister((current) => ({ ...current, error: 'Check the fields and try again.' }));
      return;
    }
    const requestBody: Record<string, unknown> = { id: trimmedId, name: trimmedName };
    if (register.description.trim() !== '') {
      requestBody.description = register.description.trim();
    }
    const configText = register.config.trim();
    if (configText !== '') {
      try {
        const parsed: unknown = JSON.parse(configText);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setRegister((current) => ({
            ...current,
            error: 'The configuration must be a JSON object.',
          }));
          return;
        }
        requestBody.defaultConfig = parsed;
      } catch {
        setRegister((current) => ({
          ...current,
          error: 'The configuration must be a JSON object.',
        }));
        return;
      }
    }
    const parsed = createGameRequestSchema.safeParse(requestBody);
    if (!parsed.success) {
      setRegister((current) => ({ ...current, error: 'Check the fields and try again.' }));
      return;
    }
    setRegister((current) => ({ ...current, busy: true }));
    try {
      await request('/games', { method: 'POST', body: parsed.data }, gameSchema);
      if (!mountedRef.current) return;
      setRegister((current) => ({
        ...current,
        busy: false,
        id: '',
        name: '',
        description: '',
        config: '',
        status: 'Registered. It is off until you turn it on.',
      }));
      await load();
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof AdminApiError && error.code === 'CONFLICT') {
        setRegister((current) => ({
          ...current,
          busy: false,
          error: 'A game with this id already exists.',
        }));
        return;
      }
      setRegister((current) => ({ ...current, busy: false, error: adminErrorText(error) }));
    }
  }

  return (
    <div data-screen={loadState.kind}>
      <h1 className="text-2xl font-bold text-ink">Game catalog</h1>
      <p className="mt-2 text-ink-muted">
        A game can only be turned on once its module is in the player app.
      </p>

      {loadState.kind === 'loading' && <p className="mt-2 text-ink-muted">Loading</p>}

      {loadState.kind === 'failed' && (
        <section className={`${cardClass} mt-4 max-w-xl`}>
          <p className="text-ink-muted">Could not reach PhirSe. Check your connection and try again.</p>
          <button
            className={`mt-4 ${secondaryButtonClass}`}
            disabled={loadBusy}
            onClick={() => { void load(); }}
            type="button"
          >
            {loadBusy ? 'Trying again' : 'Try again'}
          </button>
        </section>
      )}

      {reloadError && (
        <section className={`${cardClass} max-w-xl`}>
          <p className="text-sm text-danger" role="alert">
            Could not reach PhirSe. Check your connection and try again.
          </p>
          <button
            className={`mt-4 ${secondaryButtonClass}`}
            disabled={loadBusy}
            onClick={() => { void load(); }}
            type="button"
          >
            {loadBusy ? 'Trying again' : 'Try again'}
          </button>
        </section>
      )}

      {ready.length > 0 && (
        <div className="mt-4 space-y-4">
          {ready.map((game) => {
            const state = panelFor(game);
            const nothingToSave =
              state.name === game.name &&
              state.description === game.description &&
              state.isActive === game.isActive &&
              !configChanged(game, state.configText);
            const tagActive = game.isActive ? 'bg-leaf text-brand' : 'border border-border bg-canvas text-ink-muted';
            const tagText = game.isActive ? 'On' : 'Off';
            const errorId = `${game.id}-error`;
            const describedBy = state.error !== null ? errorId : undefined;
            return (
              <section key={game.id} aria-labelledby={`game-${game.id}-heading`} className={cardClass}>
                <h2 className={headingClass} id={`game-${game.id}-heading`}>
                  {game.name}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
                  <span className="font-mono text-ink">{game.id}</span>
                  <span className={`rounded-sm px-2 py-1 ${tagActive}`}>{tagText}</span>
                  <span className="font-mono text-ink-muted">Version {game.version}</span>
                </div>
                <form
                  aria-describedby={describedBy}
                  className="mt-4 space-y-4"
                  noValidate
                  onSubmit={(event) => {
                    event.preventDefault();
                    handleSave(game.id);
                  }}
                >
                  <div>
                    <label className={labelClass} htmlFor={`game-${game.id}-name`}>
                      Name
                    </label>
                    <input
                      aria-describedby={describedBy}
                      aria-invalid={state.error !== null}
                      autoComplete="off"
                      className={inputClass}
                      disabled={state.busy}
                      id={`game-${game.id}-name`}
                      maxLength={60}
                      onChange={(event) => { handleFieldChange(game.id, 'name', event.target.value); }}
                      type="text"
                      value={state.name}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor={`game-${game.id}-description`}>
                      Description
                    </label>
                    <textarea
                      aria-describedby={describedBy}
                      aria-invalid={state.error !== null}
                      autoComplete="off"
                      className={inputClass}
                      disabled={state.busy}
                      id={`game-${game.id}-description`}
                      maxLength={280}
                      onChange={(event) => { handleFieldChange(game.id, 'description', event.target.value); }}
                      rows={3}
                      value={state.description}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor={`game-${game.id}-config`}>
                      Default configuration (JSON)
                    </label>
                    <textarea
                      aria-describedby={describedBy}
                      aria-invalid={state.error !== null}
                      className={textareaClass}
                      disabled={state.busy}
                      id={`game-${game.id}-config`}
                      maxLength={16384}
                      onChange={(event) => { handleFieldChange(game.id, 'configText', event.target.value); }}
                      spellCheck={false}
                      value={state.configText}
                    />
                    <p className="mt-1 text-sm text-ink-muted">
                      Saving a changed configuration raises the version.
                    </p>
                  </div>
                  <div className="mt-4">
                    <label className={`${labelClass} flex cursor-pointer items-center gap-2`}>
                      <input
                        aria-describedby={describedBy}
                        aria-invalid={state.error !== null}
                        checked={state.isActive}
                        disabled={state.busy}
                        onChange={(event) => { handleFieldChange(game.id, 'isActive', event.target.checked); }}
                        type="checkbox"
                      />
                      Turn this game on
                    </label>
                  </div>
                  <button
                    className={`mt-4 ${primaryButtonClass}`}
                    disabled={state.busy || nothingToSave}
                    type="submit"
                  >
                    {state.busy ? 'Saving' : 'Save changes'}
                  </button>
                  {state.error !== null && (
                    <p className={errorClass} id={errorId} role="alert">
                      {state.error}
                    </p>
                  )}
                  {state.status !== null && (
                    <p className="mt-3 text-sm text-ink-muted" role="status">
                      {state.status}
                    </p>
                  )}
                </form>
                <ConfirmDialog
                  busy={state.busy}
                  busyLabel={
                    state.pendingPatch !== null && state.pendingPatch.isActive === true
                      ? 'Turning on'
                      : 'Turning off'
                  }
                  confirmLabel={
                    state.pendingPatch !== null && state.pendingPatch.isActive === true
                      ? 'Turn on'
                      : 'Turn off'
                  }
                  danger={state.pendingPatch !== null && state.pendingPatch.isActive === false}
                  heading={
                    state.pendingPatch !== null && state.pendingPatch.isActive === true
                      ? 'Turn on this game?'
                      : 'Turn off this game?'
                  }
                  onCancel={() => { handleCancel(game.id); }}
                  onConfirm={() => { handleConfirm(game.id); }}
                  open={state.dialogOpen}
                  text={
                    state.pendingPatch !== null && state.pendingPatch.isActive === true
                      ? 'Cafes can offer it as soon as you confirm. Check that its module is in the player app.'
                      : 'Cafes stop offering it as soon as you confirm.'
                  }
                />
              </section>
            );
          })}
        </div>
      )}

      <section className={`mt-8 ${cardClass}`}>
        <h2 className={headingClass}>Register a game</h2>
        <p className="mt-2 text-ink-muted">
          New games start off. Turn one on after its module is in the player app.
        </p>
        <form
          aria-describedby={register.error !== null ? 'register-error' : undefined}
          className="mt-4 space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void handleRegisterSubmit();
          }}
        >
          <div>
            <label className={labelClass} htmlFor="register-id">Id</label>
            <input
              aria-describedby={register.error !== null ? 'register-error' : undefined}
              aria-invalid={register.error !== null}
              autoComplete="off"
              className={inputClass}
              disabled={register.busy}
              id="register-id"
              maxLength={40}
              onChange={(event) => {
                handleRegisterFieldChange('id', event.target.value);
              }}
              placeholder="chai-catch"
              type="text"
              value={register.id}
            />
            <p className="mt-1 text-sm text-ink-muted">
              Lowercase letters, digits and single hyphens, for example chai-catch.
            </p>
          </div>
          <div>
            <label className={labelClass} htmlFor="register-name">Name</label>
            <input
              aria-describedby={register.error !== null ? 'register-error' : undefined}
              aria-invalid={register.error !== null}
              autoComplete="off"
              className={inputClass}
              disabled={register.busy}
              id="register-name"
              maxLength={60}
              onChange={(event) => {
                handleRegisterFieldChange('name', event.target.value);
              }}
              type="text"
              value={register.name}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="register-description">Description</label>
            <textarea
              aria-describedby={register.error !== null ? 'register-error' : undefined}
              aria-invalid={register.error !== null}
              autoComplete="off"
              className={inputClass}
              disabled={register.busy}
              id="register-description"
              maxLength={280}
              onChange={(event) => {
                handleRegisterFieldChange('description', event.target.value);
              }}
              rows={3}
              value={register.description}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="register-config">
              Default configuration (JSON, optional)
            </label>
            <textarea
              aria-describedby={register.error !== null ? 'register-error' : undefined}
              aria-invalid={register.error !== null}
              className={textareaClass}
              disabled={register.busy}
              id="register-config"
              onChange={(event) => {
                handleRegisterFieldChange('config', event.target.value);
              }}
              spellCheck={false}
              value={register.config}
            />
          </div>
          <button
            aria-describedby={register.error !== null ? 'register-error' : undefined}
            className={`mt-4 ${primaryButtonClass}`}
            disabled={
              register.busy ||
              register.id.trim() === '' ||
              register.name.trim() === '' ||
              !registerIdPattern.test(register.id.trim())
            }
            type="submit"
          >
            {register.busy ? 'Registering' : 'Register game'}
          </button>
          {register.error !== null && (
            <p className={errorClass} id="register-error" role="alert">
              {register.error}
            </p>
          )}
          {register.status !== null && (
            <p className="mt-3 text-sm text-ink-muted" role="status">
              {register.status}
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
