import { platformStatusSchema } from '@phirse/shared';
import { stateFromStatus, type PlayerState } from './state';

const STATUS_URL = `${import.meta.env.VITE_API_URL ?? ''}/v1/platform/status`;
const UNAVAILABLE: PlayerState = { kind: 'unavailable' };

/**
 * Ask the Launch Gate whether the platform is live.
 * Never throws: a network error, timeout, non-200 answer or invalid body is "unavailable".
 */
export async function loadStatus(): Promise<PlayerState> {
  let response: Response;
  try {
    response = await fetch(STATUS_URL, { signal: AbortSignal.timeout(8000) });
  } catch {
    return UNAVAILABLE;
  }
  if (!response.ok) {
    return UNAVAILABLE;
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return UNAVAILABLE;
  }

  const parsed = platformStatusSchema.safeParse(body);
  if (!parsed.success) {
    return UNAVAILABLE;
  }
  return stateFromStatus(parsed.data);
}
