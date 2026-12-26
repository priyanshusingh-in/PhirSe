import { useState, type SubmitEvent } from 'react';
import { createGameRequestSchema, gameSchema, type Game } from '@phirse/shared';

import { cardClass, headingClass, hintClass, inputClass, labelClass, primaryButtonClass, statusClass } from '../shared/ui';
import { AdminApiError } from './api';
import { adminErrorText } from './errors';
import { CONFIG_ERROR, FieldError, parseConfig, schemaProblem, type FormProblem } from './gameForm';
import { useAdminRequest } from './session';

const EMPTY = { id: '', name: '', description: '', config: '' };
const ERROR_ID = 'register-error';

/** The form that adds a game to the catalog. A new game always starts off, so there is no switch here. */
export function RegisterGame({ onRegistered }: { onRegistered: (game: Game) => void }) {
  const request = useAdminRequest();
  const [fields, setFields] = useState(EMPTY);
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);

  const blank = fields.id.trim() === '' || fields.name.trim() === '';
  const problemText = (field: FormProblem['field']) => (problem?.field === field ? problem.text : null);
  const described = (field: FormProblem['field']) => (problem?.field === field ? ERROR_ID : undefined);

  function edit(change: Partial<typeof EMPTY>) {
    setFields((current) => ({ ...current, ...change }));
    setProblem(null);
    setRegistered(false);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || blank) return;
    setProblem(null);
    setRegistered(false);

    let defaultConfig: unknown;
    if (fields.config.trim() !== '') {
      defaultConfig = parseConfig(fields.config);
      if (defaultConfig === undefined) {
        setProblem({ field: 'config', text: CONFIG_ERROR });
        return;
      }
    }
    const description = fields.description.trim();
    const checked = createGameRequestSchema.safeParse({
      id: fields.id.trim(),
      name: fields.name,
      ...(description === '' ? {} : { description }),
      ...(defaultConfig === undefined ? {} : { defaultConfig }),
    });
    if (!checked.success) {
      setProblem(schemaProblem(checked.error.issues[0]?.path[0]));
      return;
    }

    setBusy(true);
    try {
      const game = await request('/games', { method: 'POST', body: checked.data }, gameSchema);
      onRegistered(game);
      setFields(EMPTY);
      setRegistered(true);
    } catch (error) {
      const taken = error instanceof AdminApiError && error.code === 'CONFLICT';
      setProblem(
        taken
          ? { field: 'id', text: 'A game with this id already exists.' }
          : { field: 'form', text: adminErrorText(error) },
      );
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="register-heading" className={`mt-8 ${cardClass}`}>
      <h2 className={headingClass} id="register-heading">
        Register a game
      </h2>
      <p className="mt-2 text-ink-muted">New games start off. Turn one on after its module is in the player app.</p>
      <form
        className="mt-4 space-y-4"
        noValidate
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <div>
          <label className={labelClass} htmlFor="register-id">
            Id
          </label>
          <input
            aria-describedby={problem?.field === 'id' ? `register-id-hint ${ERROR_ID}` : 'register-id-hint'}
            aria-invalid={problem?.field === 'id'}
            autoComplete="off"
            className={`${inputClass} font-mono`}
            disabled={busy}
            id="register-id"
            maxLength={40}
            onChange={(event) => {
              edit({ id: event.target.value });
            }}
            type="text"
            value={fields.id}
          />
          <p className={hintClass} id="register-id-hint">
            Lowercase letters, digits and single hyphens, for example chai-catch.
          </p>
          <FieldError id={ERROR_ID} text={problemText('id')} />
        </div>
        <div>
          <label className={labelClass} htmlFor="register-name">
            Name
          </label>
          <input
            aria-describedby={described('name')}
            aria-invalid={problem?.field === 'name'}
            autoComplete="off"
            className={inputClass}
            disabled={busy}
            id="register-name"
            maxLength={60}
            onChange={(event) => {
              edit({ name: event.target.value });
            }}
            type="text"
            value={fields.name}
          />
          <FieldError id={ERROR_ID} text={problemText('name')} />
        </div>
        <div>
          <label className={labelClass} htmlFor="register-description">
            Description
          </label>
          <textarea
            aria-describedby={described('description')}
            aria-invalid={problem?.field === 'description'}
            autoComplete="off"
            className={inputClass}
            disabled={busy}
            id="register-description"
            maxLength={280}
            onChange={(event) => {
              edit({ description: event.target.value });
            }}
            rows={3}
            value={fields.description}
          />
          <FieldError id={ERROR_ID} text={problemText('description')} />
        </div>
        <div>
          <label className={labelClass} htmlFor="register-config">
            Default configuration (JSON, optional)
          </label>
          <textarea
            aria-describedby={described('config')}
            aria-invalid={problem?.field === 'config'}
            autoComplete="off"
            className={`${inputClass} font-mono`}
            disabled={busy}
            id="register-config"
            maxLength={16384}
            onChange={(event) => {
              edit({ config: event.target.value });
            }}
            rows={8}
            spellCheck={false}
            value={fields.config}
          />
          <FieldError id={ERROR_ID} text={problemText('config')} />
        </div>
        <div>
          <button
            aria-describedby={described('form')}
            className={primaryButtonClass}
            disabled={busy || blank}
            type="submit"
          >
            {busy ? 'Registering' : 'Register game'}
          </button>
          <FieldError id={ERROR_ID} text={problemText('form')} />
          {registered && (
            <p className={statusClass} role="status">
              Registered. It is off until you turn it on.
            </p>
          )}
        </div>
      </form>
    </section>
  );
}
