import type { Env } from '../env';
import { createMockProviders, DevOutbox } from './mock';
import type { Providers } from './types';

/** One outbox per isolate: enough for local runs and tests, never used outside mock mode. */
export const devOutbox = new DevOutbox();

export function isMockMode(env: Env): boolean {
  return env.DEV_MOCK_MODE === 'true';
}

export function createProviders(env: Env): Providers {
  if (isMockMode(env)) return createMockProviders(devOutbox);
  throw new Error('Live providers are not built yet: set DEV_MOCK_MODE=true');
}
