import { createApp } from './app';
import type { CampaignMessage } from './campaigns/queue';
import { consumeCampaigns, sweepCampaigns } from './campaigns/send';
import { pgOpenDb } from './db/client';
import type { AppDeps, Env } from './env';

export { RateLimiter } from './rate-limit/durable';

const deps: AppDeps = {
  openDb: (env) => pgOpenDb(env.HYPERDRIVE.connectionString),
  hit: (env, key, rules) => env.RATE_LIMITER.getByName(key).hit(rules),
};

export default {
  fetch: createApp(deps).fetch,
  queue: (batch, env) => consumeCampaigns(deps, env, batch),
  scheduled: (_controller, env) => sweepCampaigns(deps, env),
} satisfies ExportedHandler<Env, CampaignMessage>;
