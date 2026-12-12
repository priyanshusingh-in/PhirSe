import type { OpenDb } from './db/client';

/** Bindings the Worker receives from wrangler.jsonc. */
export interface Env {
  HYPERDRIVE: Hyperdrive;
}

/** What `createApp` needs from the outside; tests pass their own. */
export interface AppDeps {
  openDb: (env: Env) => OpenDb;
}
