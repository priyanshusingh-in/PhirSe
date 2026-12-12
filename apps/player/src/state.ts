import type { PlatformStatus } from '@phirse/shared';

/**
 * One state at a time, so two screens can never show together.
 * Temporary local state: SHR-3 moves this into `packages/shared`.
 */
export type PlayerState =
  | { kind: 'loading' }
  | { kind: 'coming-soon'; headline: string; subtext: string; supportEmail: string }
  | { kind: 'live' }
  | { kind: 'unavailable' };

export function stateFromStatus(status: PlatformStatus): PlayerState {
  if (status.isLive) {
    return { kind: 'live' };
  }
  return {
    kind: 'coming-soon',
    headline: status.comingSoon.player.headline,
    subtext: status.comingSoon.player.subtext,
    supportEmail: status.comingSoon.supportEmail,
  };
}
