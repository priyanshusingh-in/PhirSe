import { createApp } from './app';
import type { CampaignMessage } from './campaigns/queue';
import { consumeCampaigns, sweepCampaigns } from './campaigns/send';
import { pgOpenDb } from './db/client';
import { purgeDeletedPlayers } from './privacy/purge';
import { sendPlanReminders } from './owner/plan-reminders';
import { pruneExpired } from './retention';
import type { AppDeps, Env } from './env';

export { RateLimiter } from './rate-limit/durable';

const deps: AppDeps = {
  openDb: (env) => pgOpenDb(env.HYPERDRIVE.connectionString),
  hit: (env, key, rules) => env.RATE_LIMITER.getByName(key).hit(rules),
};

export default {
  fetch: createApp(deps).fetch,
  queue: (batch, env) => consumeCampaigns(deps, env, batch),
  // The erasure of deleted accounts runs even when the campaign sweep fails, and whatever the platform's state.
  scheduled: async (_controller, env) => {
    const now = new Date();
    try {
      console.info('campaign sweep', await sweepCampaigns(deps, env, now));
    } finally {
      await deps.openDb(env)(async (db) => {
        console.info('erased accounts', await purgeDeletedPlayers(db, now));
        console.info('retention', await pruneExpired(db, now));
        console.info('plan reminders', await sendPlanReminders(deps, env, db, now));
      });
    }
  },
} satisfies ExportedHandler<Env, CampaignMessage>;
