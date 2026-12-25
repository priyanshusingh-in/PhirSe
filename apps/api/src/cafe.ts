import { DEFAULT_ACCENT, type Language, type PlanState } from '@phirse/shared';
import type { tenants } from './db/schema';
import { indiaDay } from './time';

export type Tenant = typeof tenants.$inferSelect;

const GRACE_DAYS = 7;

export function branding(tenant: Tenant): { accent: string; language: Language } {
  const json = tenant.brandingJson as { accent?: string; language?: Language };
  return { accent: json.accent ?? DEFAULT_ACCENT, language: json.language ?? 'en' };
}

export function planState(paidUntil: string | null, now: Date): PlanState {
  if (paidUntil === null) return 'UNPAID';
  const today = indiaDay(now);
  if (today <= paidUntil) return 'PAID';
  const graceEnd = new Date(Date.parse(paidUntil) + GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return today <= graceEnd ? 'GRACE' : 'LAPSED';
}
