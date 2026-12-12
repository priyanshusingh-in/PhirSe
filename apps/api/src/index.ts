import { createApp } from './app';
import { pgOpenDb } from './db/client';

export { RateLimiter } from './rate-limit/durable';

export default createApp({ openDb: (env) => pgOpenDb(env.HYPERDRIVE.connectionString) });
