import {
  createCampaignRequestSchema,
  estimateRequestSchema,
  improveCopyRequestSchema,
  translateRequestSchema,
  type CampaignsResponse,
} from '@phirse/shared';
import { Hono } from 'hono';
import { getSarvamSettings } from '../admin/integrations.ts';
import type { AppDeps } from '../env';
import { AppError } from '../errors';
import { body, limit } from '../http';
import { requireOwner, type OwnerVars } from '../owner/session';
import { assertEmailReady } from '../providers';
import { copyProvider, improveCopy, translateOffer } from './copy';
import { enqueue } from './queue';
import { createCampaign, estimate, ownCampaigns } from './store';

const CREATE_LIMIT = { limit: 20, windowSeconds: 3600 };

/** Mounted under `/v1/owner`: offers to the cafe's players, who are only ever counts here. */
export function campaignRoutes(deps: AppDeps) {
  const app = new Hono<OwnerVars>();
  const owner = requireOwner(deps);

  app.get('/campaigns', owner, async (c) => {
    const answer = await deps.openDb(c.env)(async (db): Promise<CampaignsResponse> => ({
      campaigns: await ownCampaigns(db, c.get('tenant').id),
      canImproveCopy: (await copyProvider(db, c.env, await getSarvamSettings(db))) !== null,
    }));
    return c.json(answer);
  });

  app.post('/campaigns/estimate', owner, async (c) => {
    const target = await body(c, estimateRequestSchema);
    return c.json(await deps.openDb(c.env)((db) => estimate(db, c.get('tenant'), target)));
  });

  app.post('/campaigns', owner, async (c) => {
    const input = await body(c, createCampaignRequestSchema);
    const tenantId = c.get('tenant').id;
    await limit(deps, c.env, `campaign:${tenantId}`, [CREATE_LIMIT]);
    assertEmailReady(c.env);
    const made = await deps.openDb(c.env)((db) => createCampaign(db, tenantId, input));
    // If queueing fails, the hourly sweep queues these again.
    try {
      await enqueue(c.env.CAMPAIGN_QUEUE, made.toSend);
    } catch {
      console.error('campaign not queued', made.id);
    }
    return c.json({ id: made.id }, 201);
  });

  app.post('/campaigns/improve-copy', owner, async (c) => {
    const { draft, language } = await body(c, improveCopyRequestSchema);
    const tenant = c.get('tenant');
    const answer = await deps.openDb(c.env)(async (db) => {
      const settings = await getSarvamSettings(db);
      const provider = await copyProvider(db, c.env, settings);
      if (!provider) throw new AppError('AI_UNAVAILABLE', 'The copy helper is not set up');
      await limit(deps, c.env, `ai:${tenant.id}`, [{ limit: settings.dailyLimitPerTenant, windowSeconds: 86_400 }]);
      return improveCopy(provider, { cafeName: tenant.name, draft, language });
    });
    return c.json(answer);
  });

  // Same switch, key and daily limit as the copy helper.
  app.post('/campaigns/translate', owner, async (c) => {
    const input = await body(c, translateRequestSchema);
    const tenant = c.get('tenant');
    const answer = await deps.openDb(c.env)(async (db) => {
      const settings = await getSarvamSettings(db);
      const provider = await copyProvider(db, c.env, settings);
      if (!provider) throw new AppError('AI_UNAVAILABLE', 'Translation is not set up');
      await limit(deps, c.env, `ai:${tenant.id}`, [{ limit: settings.dailyLimitPerTenant, windowSeconds: 86_400 }]);
      return translateOffer(provider, input);
    });
    return c.json(answer);
  });

  return app;
}
