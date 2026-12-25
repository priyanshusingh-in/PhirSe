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
  /** "true" swaps every provider for a mock and turns on `/v1/dev/outbox`. Never set in production. */
  DEV_MOCK_MODE?: string;
  PASSWORD_PEPPER: string;
  ENCRYPTION_KEYS: string;
  /** Keys the player's Google subject and the stop-link tokens; also hashes consent IPs. */
  PLAYER_HMAC_PEPPER: string;
  /** Where the player app is served. Google returns the browser here, so it must be the exact origin the browser uses. */
  PLAYER_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Resend's API key. Needed before any email is sent outside mock mode. */
  RESEND_API_KEY?: string;
  /** The From line of every email. Defaults to PhirSe <noreply@send.bytefwd.tech>. */
  EMAIL_FROM?: string;
  /** Svix signing secret of the Resend webhook (starts with whsec_). */
  RESEND_WEBHOOK_SECRET?: string;
  STAFF_PIN_PEPPER: string;
  /** Where the partner dashboard is served, for links in emails. */
  DASHBOARD_ORIGIN: string;
  /** Set when Super-Admin has its own host; admin writes are then accepted only from there. */
  ADMIN_ORIGIN?: string;
}

/** What `createApp` needs from the outside; tests pass their own. */
export interface AppDeps {
  openDb: (env: Env) => OpenDb;
  hit: (env: Env, key: string, rules: Rule[]) => Promise<Verdict>;
}
