import { platformStatusSchema } from '@phirse/shared';

/** What the partner area knows about the Launch Gate. */
export type PartnerStatus =
  | { kind: 'loading' }
  | { kind: 'coming-soon'; headline: string; subtext: string; supportEmail: string }
  | { kind: 'live' }
  | { kind: 'unavailable' };

const TIMEOUT_MS = 8000;

/**
 * Ask `GET /v1/platform/status` whether the platform is live.
 *
 * Uses the partner texts only, validates every body with the shared schema and
 * never throws: any failure becomes `unavailable`.
 */
export async function loadPartnerStatus(): Promise<PartnerStatus> {
  const base = import.meta.env.VITE_API_URL ?? '';

  try {
    const response = await fetch(`${base}/v1/platform/status`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      return { kind: 'unavailable' };
    }

    const body: unknown = await response.json();
    const parsed = platformStatusSchema.safeParse(body);
    if (!parsed.success) {
      return { kind: 'unavailable' };
    }

    if (parsed.data.isLive) {
      return { kind: 'live' };
    }

    return {
      kind: 'coming-soon',
      headline: parsed.data.comingSoon.partner.headline,
      subtext: parsed.data.comingSoon.partner.subtext,
      supportEmail: parsed.data.comingSoon.supportEmail,
    };
  } catch {
    return { kind: 'unavailable' };
  }
}
