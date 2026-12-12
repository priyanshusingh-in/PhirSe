import { createApp } from './app';
import { pgOpenDb } from './db/client';

export default createApp({ openDb: (env) => pgOpenDb(env.HYPERDRIVE.connectionString) });
