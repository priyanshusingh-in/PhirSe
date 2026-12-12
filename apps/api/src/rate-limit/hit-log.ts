// Sliding-window rate limit over a small SQL table. Kept free of Workers imports so Node tests can run it.

/** The part of the Durable Object SQL API this code uses. */
export interface SqlRunner {
  exec<T extends Record<string, string | number | null>>(query: string, ...params: (string | number)[]): { toArray(): T[] };
}

export interface Rule {
  /** Hits allowed inside the window. */
  limit: number;
  windowSeconds: number;
}

export type Verdict = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function ensureSchema(sql: SqlRunner): void {
  sql.exec('create table if not exists hits (ts integer not null)');
  sql.exec('create index if not exists hits_ts on hits (ts)');
}

/**
 * Count one hit if every rule allows it; otherwise count nothing and say how long to wait.
 * All rules are checked together so a refused hit never uses up part of another window.
 */
export function consume(sql: SqlRunner, rules: Rule[], nowMs: number): Verdict {
  if (rules.length === 0) throw new Error('at least one rule is required');
  for (const r of rules) {
    if (!Number.isInteger(r.limit) || r.limit < 1 || !Number.isInteger(r.windowSeconds) || r.windowSeconds < 1) {
      throw new Error('a rule needs a whole limit and window of at least 1');
    }
  }

  const longest = Math.max(...rules.map((r) => r.windowSeconds));
  sql.exec('delete from hits where ts <= ?', nowMs - longest * 1000);

  let retryAfterSeconds = 0;
  for (const rule of rules) {
    const hits = sql
      .exec<{ ts: number }>('select ts from hits where ts > ? order by ts asc', nowMs - rule.windowSeconds * 1000)
      .toArray();
    const blocking = hits[hits.length - rule.limit];
    if (hits.length >= rule.limit && blocking) {
      retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((blocking.ts + rule.windowSeconds * 1000 - nowMs) / 1000));
    }
  }
  if (retryAfterSeconds > 0) return { allowed: false, retryAfterSeconds };

  sql.exec('insert into hits (ts) values (?)', nowMs);
  return { allowed: true };
}
