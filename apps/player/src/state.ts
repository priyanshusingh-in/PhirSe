import type { PlatformStatus, PlayerState } from '@phirse/shared';

export type { PlayerState };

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
