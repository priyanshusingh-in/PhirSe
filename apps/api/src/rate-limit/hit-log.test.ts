import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { consume, ensureSchema, type SqlRunner } from './hit-log';

// node:sqlite stands in for the Durable Object's SQLite.
function memorySql(): SqlRunner {
  const db = new DatabaseSync(':memory:');
  return {
    // Runs at once, like the real exec.
    exec: <T extends Record<string, string | number | null>>(query: string, ...params: (string | number)[]) => {
      const rows = db.prepare(query).all(...params) as T[];
      return { toArray: () => rows };
    },
  };
}

const SECOND = 1000;
const phone = [
  { limit: 3, windowSeconds: 15 * 60 },
  { limit: 5, windowSeconds: 24 * 60 * 60 },
];

describe('consume', () => {
  let sql: SqlRunner;
  beforeEach(() => {
    sql = memorySql();
    ensureSchema(sql);
  });

  it('allows up to the limit, then refuses with the wait time', () => {
    const t0 = 1_000_000_000;
    for (let i = 0; i < 3; i++) expect(consume(sql, phone, t0 + i * SECOND)).toEqual({ allowed: true });
    // Oldest hit was at t0, so a 4th is allowed 15 minutes after t0.
    expect(consume(sql, phone, t0 + 10 * SECOND)).toEqual({ allowed: false, retryAfterSeconds: 15 * 60 - 10 });
  });

  it('lets a hit through once the oldest one leaves the window', () => {
    const t0 = 1_000_000_000;
    for (let i = 0; i < 3; i++) consume(sql, phone, t0 + i * SECOND);
    expect(consume(sql, phone, t0 + 15 * 60 * SECOND).allowed).toBe(true);
  });

  it('applies the longer window too: a 6th hit in a day is refused', () => {
    const t0 = 1_000_000_000;
    const gap = 16 * 60 * SECOND; // each hit clears the 15 minute window
    for (let i = 0; i < 5; i++) expect(consume(sql, phone, t0 + i * gap).allowed).toBe(true);
    const sixth = consume(sql, phone, t0 + 5 * gap);
    expect(sixth.allowed).toBe(false);
    if (!sixth.allowed) expect(sixth.retryAfterSeconds).toBe(24 * 60 * 60 - 5 * 16 * 60);
  });

  it('does not count a refused hit', () => {
    const t0 = 1_000_000_000;
    for (let i = 0; i < 3; i++) consume(sql, phone, t0 + i * SECOND);
    for (let i = 0; i < 20; i++) consume(sql, phone, t0 + 5 * SECOND);
    // Only the three allowed hits count, so the wait ends 15 minutes after the first.
    expect(consume(sql, phone, t0 + 15 * 60 * SECOND).allowed).toBe(true);
  });

  it('keeps separate keys separate by using separate stores', () => {
    const other = memorySql();
    ensureSchema(other);
    for (let i = 0; i < 3; i++) consume(sql, phone, 1_000_000_000 + i);
    expect(consume(other, phone, 1_000_000_000).allowed).toBe(true);
  });

  it('rejects bad rules', () => {
    expect(() => consume(sql, [], 0)).toThrow(/at least one/);
    expect(() => consume(sql, [{ limit: 0, windowSeconds: 60 }], 0)).toThrow(/whole limit/);
    expect(() => consume(sql, [{ limit: 1, windowSeconds: 1.5 }], 0)).toThrow(/whole limit/);
  });
});
