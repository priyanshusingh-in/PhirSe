import type { z } from 'zod';
import type { Flavour } from './flavour';
import { perfectPourConfigSchema, judgePerfectPour } from './perfect-pour';

/** One finished round as the server sees it. Config and telemetry are untrusted until the game's own rules parse them. */
export interface Round {
  seed: string;
  config: unknown;
  telemetry: unknown;
  /** Time between session start and submission, measured by the server. */
  elapsedMs: number;
}

export type Judgement =
  | { kind: 'valid'; score: number; won: boolean; nearMiss: boolean }
  | { kind: 'cheat'; reason: string };

/** The part of a game that player and API share: what an owner can configure, and how a round is scored. */
export interface GameRules {
  configSchema: z.ZodType<Record<string, unknown>>;
  judge(round: Round): Judgement;
}

/** Rules by game id. A catalog game without rules here cannot be offered to cafes yet. */
export const GAME_RULES: Readonly<Record<string, GameRules | undefined>> = {
  'perfect-pour': { configSchema: perfectPourConfigSchema, judge: judgePerfectPour },
};

export interface GameOptions {
  seed: string;
  config: unknown;
  /** The cafe's accent, a fill colour only. */
  accent: string;
  /** What this round is for, as the cafe wrote it. */
  reward: string;
  muted: boolean;
  /** The cafe's local flavour, for the cheers. */
  flavour: Flavour;
  /** Called once, when the round is over. The telemetry goes to the API as it is. */
  onFinish(telemetry: unknown): void;
}

export interface GameHandle {
  setMuted(muted: boolean): void;
  destroy(): void;
}

/** What a game's lazy chunk exports. `Host` is the browser's element type, which this package does not know. */
export interface GameModule<Host> {
  mount(host: Host, options: GameOptions): GameHandle;
}
