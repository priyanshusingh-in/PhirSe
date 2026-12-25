import { OTP_LIFETIME_SECONDS, OTP_MAX_ATTEMPTS } from '@phirse/shared';
import { and, count, desc, eq, gt, gte, isNull, lt, sql } from 'drizzle-orm';
import { otpHash, safeEqual } from '../crypto';
import type { Db } from '../db/client';
import { otpUsageMonthly, otpVerifications, platformConfig } from '../db/schema';
import type { Env } from '../env';
import { AppError } from '../errors';
import { createProviders } from '../providers';
import { indiaDay, startOfIndiaDay } from '../time';

function newCode(): string {
  // Rejection sampling: every 4-digit code is equally likely.
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while ((value[0] ?? 0) >= 4_294_960_000);
  return String((value[0] ?? 0) % 10_000).padStart(4, '0');
}

/** Daily circuit breakers (spec 5.4): too many codes in one day means abuse or a fault. */
async function checkBreakers(db: Db, tenantId: string, now: Date): Promise<void> {
  const [config] = await db.select().from(platformConfig).limit(1);
  if (!config || (config.otpOverrideUntil !== null && config.otpOverrideUntil > now)) return;
  const since = startOfIndiaDay(now);
  const [all] = await db.select({ n: count() }).from(otpVerifications).where(gte(otpVerifications.createdAt, since));
  const [cafe] = await db
    .select({ n: count() })
    .from(otpVerifications)
    .where(and(eq(otpVerifications.tenantId, tenantId), gte(otpVerifications.createdAt, since)));
  if ((all?.n ?? 0) >= config.otpDailyLimitGlobal || (cafe?.n ?? 0) >= config.otpDailyLimitPerTenant) {
    throw new AppError('OTP_PAUSED', 'Codes are paused for today. Try again tomorrow.');
  }
}

export async function sendOtp(db: Db, env: Env, tenantId: string, phone: string, hmac: string): Promise<void> {
  const now = new Date();
  await checkBreakers(db, tenantId, now);
  const code = newCode();
  // A new code cancels the earlier ones.
  await db
    .update(otpVerifications)
    .set({ expiresAt: now })
    .where(
      and(
        eq(otpVerifications.phoneHmac, hmac),
        eq(otpVerifications.tenantId, tenantId),
        isNull(otpVerifications.verifiedAt),
        gt(otpVerifications.expiresAt, now),
      ),
    );
  await db.insert(otpVerifications).values({
    phoneHmac: hmac,
    tenantId,
    otpHash: await otpHash(env.OTP_PEPPER, tenantId, hmac, code),
    createdAt: now,
    expiresAt: new Date(now.getTime() + OTP_LIFETIME_SECONDS * 1000),
  });
  try {
    await createProviders(env).whatsapp.sendOtp(phone, code);
  } catch {
    throw new AppError('MESSAGE_NOT_SENT', 'We could not send the code. Try again.');
  }
  // Counted for billing; quota and overage charges come with billing (API-24).
  await db
    .insert(otpUsageMonthly)
    .values({ tenantId, yearMonth: indiaDay(now).slice(0, 7), otpsSent: 1 })
    .onConflictDoUpdate({
      target: [otpUsageMonthly.tenantId, otpUsageMonthly.yearMonth],
      set: { otpsSent: sql`${otpUsageMonthly.otpsSent} + 1` },
    });
}

/** Spend the latest code for this phone at this cafe, or throw. */
export async function checkOtp(db: Db, env: Env, tenantId: string, hmac: string, code: string): Promise<void> {
  const now = new Date();
  const [latest] = await db
    .select()
    .from(otpVerifications)
    .where(and(eq(otpVerifications.phoneHmac, hmac), eq(otpVerifications.tenantId, tenantId)))
    .orderBy(desc(otpVerifications.createdAt))
    .limit(1);
  const expired = new AppError('OTP_EXPIRED', 'This code has expired. Ask for a new one.');
  if (!latest || latest.verifiedAt !== null || latest.expiresAt <= now) throw expired;
  // The attempt is counted before the code is compared, so parallel guesses cannot exceed the limit.
  const [counted] = await db
    .update(otpVerifications)
    .set({ attempts: sql`${otpVerifications.attempts} + 1` })
    .where(and(eq(otpVerifications.id, latest.id), lt(otpVerifications.attempts, OTP_MAX_ATTEMPTS)))
    .returning({ id: otpVerifications.id });
  if (!counted) throw expired;
  if (!safeEqual(await otpHash(env.OTP_PEPPER, tenantId, hmac, code), latest.otpHash)) {
    throw new AppError('OTP_INVALID', 'That code is not right');
  }
  const [used] = await db
    .update(otpVerifications)
    .set({ verifiedAt: now })
    .where(and(eq(otpVerifications.id, latest.id), isNull(otpVerifications.verifiedAt)))
    .returning({ id: otpVerifications.id });
  if (!used) throw expired;
}
