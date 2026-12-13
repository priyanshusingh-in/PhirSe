import { describe, expect, it } from 'vitest';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import type { Verdict } from '../rate-limit/hit-log';
import { ADMIN_LOGIN_LIMITS, limitAdminAttempt } from './limits';

function fixture(verdicts: Record<string, Verdict> = {}) {
  const calls: { key: string; rules: { limit: number; windowSeconds: number }[] }[] = [];
  const deps: AppDeps = {
    openDb: () => () => Promise.reject(new Error('database unused')),
    hit: (_env, key, rules) => {
      calls.push({ key, rules });
      return Promise.resolve(verdicts[key] ?? { allowed: true });
    },
  };
  return { deps, calls };
}

const env = {} as Env;

async function capture(promise: Promise<void>): Promise<AppError | null> {
  try {
    await promise;
    return null;
  } catch (error: unknown) {
    return error instanceof AppError ? error : null;
  }
}

describe('admin login limits', () => {
  it('allows when both keys allow and calls both configured rules', async () => {
    const { deps, calls } = fixture();
    await limitAdminAttempt(deps, env, 'A@B.in', '203.0.113.7');
    expect(calls.map(({ key }) => key)).toEqual([
      'admin-login:email:a@b.in',
      'admin-login:ip:203.0.113.7',
    ]);
    expect(calls.map(({ rules }) => rules)).toEqual([[ADMIN_LOGIN_LIMITS.perEmail], [ADMIN_LOGIN_LIMITS.perIp]]);
  });

  it.each([
    ['email', 12, 0, 12],
    ['ip', 0, 17, 17],
    ['both', 12, 17, 17],
  ])('refuses %s limit and reports the largest retry delay', async (which, emailWait, ipWait, expected) => {
    const verdicts: Record<string, Verdict> = {};
    if (emailWait) verdicts['admin-login:email:a@b.in'] = { allowed: false, retryAfterSeconds: emailWait };
    if (ipWait) verdicts['admin-login:ip:203.0.113.7'] = { allowed: false, retryAfterSeconds: ipWait };
    const { deps, calls } = fixture(verdicts);
    const error = await capture(limitAdminAttempt(deps, env, 'A@B.in', '203.0.113.7'));
    expect(error?.code).toBe('RATE_LIMITED');
    expect(error?.message).toBe('Too many attempts. Try again later.');
    expect(error?.retryAfterSeconds).toBe(expected);
    expect(calls).toHaveLength(2);
    expect(which).toBeTruthy();
  });

  it('maps case variants to the same lowercased email key and uses unknown for absent IP', async () => {
    const { deps, calls } = fixture();
    await limitAdminAttempt(deps, env, 'A@B.in', '');
    await limitAdminAttempt(deps, env, 'a@b.in', '');
    expect(calls[0]?.key).toBe('admin-login:email:a@b.in');
    expect(calls[1]?.key).toBe('admin-login:ip:unknown');
    expect(calls[2]?.key).toBe(calls[0]?.key);
  });
});
