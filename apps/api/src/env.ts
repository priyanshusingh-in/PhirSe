import type { CampaignMessage } from './campaigns/queue';
import type { OpenDb } from './db/client';
import type { RateLimiter } from './rate-limit/durable';
import type { Rule, Verdict } from './rate-limit/hit-log';

/** Bindings the Worker receives from wrangler.jsonc. */
export interface Env {
  HYPERDRIVE: Hyperdrive;
  RATE_LIMITER: DurableObjectNamespace<RateLimiter>;
  CAMPAIGN_QUEUE: Queue<CampaignMessage>;
  /** Cafe photos. */
  IMAGES: R2Bucket;
  /** The string typed into Meta's webhook setup, echoed back when Meta checks the address. */
  META_VERIFY_TOKEN?: string;
  /** "true" swaps every provider for a mock and turns on `/v1/dev/outbox`. Never set in production. */
  DEV_MOCK_MODE?: string;
  PASSWORD_PEPPER: string;
  ENCRYPTION_KEYS: string;
  PHONE_HMAC_PEPPER: string;
  OTP_PEPPER: string;
  STAFF_PIN_PEPPER: string;
  /** Where the partner dashboard is served, for links in emails. */
  DASHBOARD_ORIGIN: string;
}

/** What `createApp` needs from the outside; tests pass their own. */
export interface AppDeps {
  openDb: (env: Env) => OpenDb;
  hit: (env: Env, key: string, rules: Rule[]) => Promise<Verdict>;
}
