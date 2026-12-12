import { DurableObject } from 'cloudflare:workers';
import { consume, ensureSchema, type Rule, type Verdict } from './hit-log';

/** One instance per limited key (a phone, an IP, a tenant). Reach it with `env.RATE_LIMITER.getByName(key)`. */
export class RateLimiter extends DurableObject {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    ensureSchema(ctx.storage.sql);
  }

  /** Count one hit against every rule, or refuse it. */
  hit(rules: Rule[]): Verdict {
    return consume(this.ctx.storage.sql, rules, Date.now());
  }
}
