import { errorClass } from '../shared/ui';

export const CHECK_FIELDS_ERROR = 'Check the fields and try again.';
export const CONFIG_ERROR = 'The configuration must be a JSON object.';

/** One message and the control it belongs under. `form` is for answers no single field caused. */
export interface FormProblem {
  field: 'id' | 'name' | 'description' | 'config' | 'form';
  text: string;
}

/**
 * The typed configuration as a JSON value, or `undefined` when it cannot be read or is too long.
 * Whether it is an object is for the shared schema to say (see `schemaProblem`).
 */
export function parseConfig(text: string): unknown {
  if (text.length > 16384) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Where a shared-schema rejection goes, from the first key zod complained about. */
export function schemaProblem(key: PropertyKey | undefined): FormProblem {
  if (key === 'defaultConfig') return { field: 'config', text: CONFIG_ERROR };
  const field = key === 'id' || key === 'name' || key === 'description' ? key : 'form';
  return { field, text: CHECK_FIELDS_ERROR };
}

export function FieldError({ id, text }: { id: string; text: string | null }) {
  return text === null ? null : (
    <p className={errorClass} id={id} role="alert">
      {text}
    </p>
  );
}
