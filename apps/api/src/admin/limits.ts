import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import type { Rule } from '../rate-limit/hit-log';

export const ADMIN_LOGIN_LIMITS = {
  perEmail: { limit: 10, windowSeconds: 900 },
  perIp: { limit: 20, windowSeconds: 900 },
} satisfies { perEmail: Rule; perIp: Rule };

/** Count each admin auth attempt against both email and IP keys, even if one key refuses it. */
export async function limitAdminAttempt(deps: AppDeps, env: Env, email: string, ip: string): Promise<void> {
  const [emailVerdict, ipVerdict] = await Promise.all([
    deps.hit(env, `admin-login:email:${email.trim().toLowerCase()}`, [ADMIN_LOGIN_LIMITS.perEmail]),
    deps.hit(env, `admin-login:ip:${ip || 'unknown'}`, [ADMIN_LOGIN_LIMITS.perIp]),
  ]);
  if (!emailVerdict.allowed || !ipVerdict.allowed) {
    const retryAfterSeconds = Math.max(
      emailVerdict.allowed ? 0 : emailVerdict.retryAfterSeconds,
      ipVerdict.allowed ? 0 : ipVerdict.retryAfterSeconds,
    );
    throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', retryAfterSeconds);
  }
}
