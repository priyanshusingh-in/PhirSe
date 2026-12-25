// Hourly owner mails about the plan: a few days before the paid-until date, and once when the grace days start.
// Each goes out once per paid period, and counts inside the owner-mail budget.
import { and, eq, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { graceEnd, planState } from '../cafe';
import type { Conn } from '../db/client';
import { tenants } from '../db/schema';
import { createProviders } from '../providers';
import type { AppDeps, Env } from '../env';
import { indiaDay } from '../time';
import { OWNER_MAIL_DAY } from './routes';

const DAY_MS = 24 * 60 * 60 * 1000;
const SOON_DAYS = 3;

type Tenant = typeof tenants.$inferSelect;
type Kind = 'SOON' | 'GRACE';

/** Returns how many reminders were sent this run. */
export async function sendPlanReminders(deps: AppDeps, env: Env, db: Conn, now: Date): Promise<number> {
  const today = indiaDay(now);
  const rows = await db
    .select()
    .from(tenants)
    .where(and(eq(tenants.status, 'ACTIVE'), isNotNull(tenants.planPaidUntil)));
  let sent = 0;
  for (const tenant of rows) {
    const paidUntil = tenant.planPaidUntil;
    if (paidUntil === null) continue;
    const soonFrom = new Date(Date.parse(paidUntil) - SOON_DAYS * DAY_MS).toISOString().slice(0, 10);
    const plan = planState(paidUntil, now);
    if (plan === 'GRACE' && tenant.planReminderGraceFor !== paidUntil) {
      if (await remind(deps, env, db, tenant, 'GRACE', paidUntil)) sent += 1;
    } else if (plan === 'PAID' && today >= soonFrom && tenant.planReminderSoonFor !== paidUntil) {
      if (await remind(deps, env, db, tenant, 'SOON', paidUntil)) sent += 1;
    }
  }
  return sent;
}

async function remind(deps: AppDeps, env: Env, db: Conn, tenant: Tenant, kind: Kind, paidUntil: string): Promise<boolean> {
  const budget = await deps.hit(env, 'owner-mail:all', [OWNER_MAIL_DAY]);
  if (!budget.allowed) return false;
  // Claim the period first, so an overlapping run cannot send the same mail twice.
  const claim = kind === 'SOON' ? { planReminderSoonFor: paidUntil } : { planReminderGraceFor: paidUntil };
  const column = kind === 'SOON' ? tenants.planReminderSoonFor : tenants.planReminderGraceFor;
  const [claimed] = await db
    .update(tenants)
    .set(claim)
    .where(and(eq(tenants.id, tenant.id), or(isNull(column), ne(column, paidUntil))))
    .returning({ id: tenants.id });
  if (!claimed) return false;

  const text =
    kind === 'SOON'
      ? `Your PhirSe plan runs until ${paidUntil}. Renew before then and your cafe keeps working without a break. Open ${env.DASHBOARD_ORIGIN} to renew.`
      : `Your PhirSe plan ended on ${paidUntil}. Your cafe keeps working until ${graceEnd(paidUntil)}, then players cannot join. Open ${env.DASHBOARD_ORIGIN} to renew.`;
  const subject = kind === 'SOON' ? 'Your PhirSe plan ends soon' : 'Your PhirSe plan has ended';
  try {
    await createProviders(env).email.send(tenant.ownerEmail, subject, text);
    return true;
  } catch {
    // Not sent: release the claim so the next run tries again.
    const previous = kind === 'SOON' ? { planReminderSoonFor: tenant.planReminderSoonFor } : { planReminderGraceFor: tenant.planReminderGraceFor };
    await db.update(tenants).set(previous).where(eq(tenants.id, tenant.id));
    console.error('plan reminder not sent', kind);
    return false;
  }
}
