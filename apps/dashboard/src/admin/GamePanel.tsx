import { useState, type SubmitEvent } from 'react';
import { gamePatchSchema, gameSchema, type Game, type GamePatch } from '@phirse/shared';

import { ConfirmDialog } from '../shared/ConfirmDialog';
import {
  cardClass,
  headingClass,
  hintClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  statusClass,
  tagOffClass,
  tagOnClass,
} from '../shared/ui';
import { AdminApiError } from './api';
import { adminErrorText } from './errors';
import { CONFIG_ERROR, FieldError, parseConfig, schemaProblem, type FormProblem } from './gameForm';
import { useAdminRequest } from './session';

interface Fields {
  name: string;
  description: string;
  configText: string;
  isActive: boolean;
}

interface GamePanelProps {
  game: Game;
  onSaved: (game: Game) => void;
}

/** One game of the catalog. Only what the admin has typed is kept here; the rest is read from `game`. */
export function GamePanel({ game, onSaved }: GamePanelProps) {
  const request = useAdminRequest();
  const [draft, setDraft] = useState<Partial<Fields>>({});
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<GamePatch | null>(null);

  const savedConfig = JSON.stringify(game.defaultConfig, null, 2);
  const fields: Fields = {
    name: game.name,
    description: game.description,
    configText: savedConfig,
    isActive: game.isActive,
    ...draft,
  };

  const changes: GamePatch = {};
  if (fields.name.trim() !== game.name) changes.name = fields.name.trim();
  if (fields.description.trim() !== game.description) changes.description = fields.description.trim();
  if (fields.isActive !== game.isActive) changes.isActive = fields.isActive;
  const configChanged = fields.configText !== savedConfig;
  const nothingToSave = !configChanged && Object.keys(changes).length === 0;

  const id = `game-${game.id}`;
  const errorId = `${id}-error`;
  const problemText = (field: FormProblem['field']) => (problem?.field === field ? problem.text : null);
  const described = (field: FormProblem['field']) => (problem?.field === field ? errorId : undefined);
  const turningOn = confirming?.isActive === true;

  function edit(change: Partial<Fields>) {
    setDraft((current) => ({ ...current, ...change }));
    setProblem(null);
    setSaved(false);
  }

  async function save(patch: GamePatch) {
    setBusy(true);
    try {
      const updated = await request(`/games/${game.id}`, { method: 'PATCH', body: patch }, gameSchema);
      onSaved(updated);
      setDraft({});
      setSaved(true);
    } catch (error) {
      const gone = error instanceof AdminApiError && error.code === 'NOT_FOUND';
      setProblem({ field: 'form', text: gone ? 'This game is gone. Reload the page.' : adminErrorText(error) });
    }
    setBusy(false);
    setConfirming(null);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || nothingToSave) return;
    setProblem(null);
    setSaved(false);

    let defaultConfig: unknown;
    if (configChanged) {
      defaultConfig = parseConfig(fields.configText);
      if (defaultConfig === undefined) {
        setProblem({ field: 'config', text: CONFIG_ERROR });
        return;
      }
    }
    const checked = gamePatchSchema.safeParse(configChanged ? { ...changes, defaultConfig } : changes);
    if (!checked.success) {
      setProblem(schemaProblem(checked.error.issues[0]?.path[0]));
      return;
    }
    // Only the on or off switch asks first.
    if (checked.data.isActive === undefined) void save(checked.data);
    else setConfirming(checked.data);
  }

  return (
    <section aria-labelledby={`${id}-heading`} className={cardClass}>
      <h2 className={headingClass} id={`${id}-heading`}>
        {game.name}
      </h2>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
        <span className="font-mono text-ink">{game.id}</span>
        <span className={game.isActive ? tagOnClass : tagOffClass}>{game.isActive ? 'On' : 'Off'}</span>
        <span className="font-mono text-ink-muted">Version {game.version}</span>
      </div>

      <form className="mt-4 space-y-4" noValidate onSubmit={submit}>
        <div>
          <label className={labelClass} htmlFor={`${id}-name`}>
            Name
          </label>
          <input
            aria-describedby={described('name')}
            aria-invalid={problem?.field === 'name'}
            autoComplete="off"
            className={inputClass}
            disabled={busy}
            id={`${id}-name`}
            maxLength={60}
            onChange={(event) => {
              edit({ name: event.target.value });
            }}
            type="text"
            value={fields.name}
          />
          <FieldError id={errorId} text={problemText('name')} />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${id}-description`}>
            Description
          </label>
          <textarea
            aria-describedby={described('description')}
            aria-invalid={problem?.field === 'description'}
            autoComplete="off"
            className={inputClass}
            disabled={busy}
            id={`${id}-description`}
            maxLength={280}
            onChange={(event) => {
              edit({ description: event.target.value });
            }}
            rows={3}
            value={fields.description}
          />
          <FieldError id={errorId} text={problemText('description')} />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${id}-config`}>
            Default configuration (JSON)
          </label>
          <textarea
            aria-describedby={described('config')}
            aria-invalid={problem?.field === 'config'}
            autoComplete="off"
            className={`${inputClass} font-mono`}
            disabled={busy}
            id={`${id}-config`}
            maxLength={16384}
            onChange={(event) => {
              edit({ configText: event.target.value });
            }}
            rows={8}
            spellCheck={false}
            value={fields.configText}
          />
          <p className={hintClass}>Saving a changed configuration raises the version.</p>
          <FieldError id={errorId} text={problemText('config')} />
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <input
            checked={fields.isActive}
            className="h-5 w-5 accent-brand"
            disabled={busy}
            onChange={(event) => {
              edit({ isActive: event.target.checked });
            }}
            type="checkbox"
          />
          Turn this game on
        </label>
        <div>
          <button
            aria-describedby={described('form')}
            className={primaryButtonClass}
            disabled={busy || nothingToSave}
            type="submit"
          >
            {busy ? 'Saving' : 'Save changes'}
          </button>
          <FieldError id={errorId} text={problemText('form')} />
          {saved && (
            <p className={statusClass} role="status">
              Saved.
            </p>
          )}
        </div>
      </form>

      <ConfirmDialog
        busy={busy}
        busyLabel={turningOn ? 'Turning on' : 'Turning off'}
        confirmLabel={turningOn ? 'Turn on' : 'Turn off'}
        danger={!turningOn}
        heading={turningOn ? 'Turn on this game?' : 'Turn off this game?'}
        onCancel={() => {
          // Escape and the scrim reach this even while the request is running.
          if (!busy) setConfirming(null);
        }}
        onConfirm={() => {
          if (confirming !== null) void save(confirming);
        }}
        open={confirming !== null}
        text={
          turningOn
            ? 'Cafes can offer it as soon as you confirm. Check that its module is in the player app.'
            : 'Cafes stop offering it as soon as you confirm.'
        }
      />
    </section>
  );
}
