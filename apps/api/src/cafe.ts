import { DEFAULT_ACCENT, DEFAULT_FLAVOUR, type Flavour, type Language, type PlanState } from '@phirse/shared';
import type { tenants } from './db/schema';
import { indiaDay } from './time';

export type Tenant = typeof tenants.$inferSelect;

export const GRACE_DAYS = 7;

export function branding(tenant: Tenant): { accent: string; language: Language; flavour: Flavour } {
  const json = tenant.brandingJson as { accent?: string; language?: Language; flavour?: Flavour };
  return { accent: json.accent ?? DEFAULT_ACCENT, language: json.language ?? 'en', flavour: json.flavour ?? DEFAULT_FLAVOUR };
}

/** May this cafe take new players and send codes: active, email confirmed, and paid or within the grace days. */
export function canServe(tenant: Tenant, now: Date): boolean {
  const plan = planState(tenant.planPaidUntil, now);
  return tenant.status === 'ACTIVE' && tenant.emailVerifiedAt !== null && (plan === 'PAID' || plan === 'GRACE');
}

/** The last day of the grace days after a paid-until date (YYYY-MM-DD). */
export function graceEnd(paidUntil: string): string {
  return new Date(Date.parse(paidUntil) + GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function planState(paidUntil: string | null, now: Date): PlanState {
  if (paidUntil === null) return 'UNPAID';
  const today = indiaDay(now);
  if (today <= paidUntil) return 'PAID';
  return today <= graceEnd(paidUntil) ? 'GRACE' : 'LAPSED';
}
