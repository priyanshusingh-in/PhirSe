// The copy helper (spec 5.3). The model sees only the cafe's public name, the draft and the language.
import {
  CAMPAIGN_MESSAGE_MAX,
  improveCopyResponseSchema,
  type ImproveCopyResponse,
  type Language,
  type SarvamSettings,
} from '@phirse/shared';
import { readSecret } from '../admin/integrations.ts';
import { parseKeyRing } from '../crypto';
import type { Db } from '../db/client';
import type { Env } from '../env';
import { AppError } from '../errors';
import { createProviders, isMockMode } from '../providers';
import type { SarvamAIProvider } from '../providers/types';
import { createSarvam } from '../providers/sarvam';

const BANNED = /elevate|unlock|unleash|game[- ]?changer|guaranteed|cure[sd]?\b|medicine|loan|invest|lottery|jackpot/i;
const unavailable = () => new AppError('AI_UNAVAILABLE', 'The copy helper is not available right now. Write your own text.');

/** Strip links and markup from each draft, then refuse the whole answer if any draft breaks a rule. */
export function cleanDrafts(answer: unknown): ImproveCopyResponse {
  const parsed = improveCopyResponseSchema.safeParse(answer);
  if (!parsed.success) throw unavailable();
  const drafts = parsed.data.drafts.map(({ style, text }) => ({
    style,
    text: text
      .replace(/<[^>]*>/g, ' ')
      .replace(/(https?:\/\/|www\.)\S+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  }));
  const bad = drafts.some(
    ({ text }) =>
      text.length < 10 ||
      text.length > CAMPAIGN_MESSAGE_MAX ||
      BANNED.test(text) ||
      (text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0) > 2,
  );
  if (bad) throw unavailable();
  return { drafts };
}

/** Null when Super-Admin has not switched the helper on or saved a key. */
export async function copyProvider(db: Db, env: Env, settings: SarvamSettings): Promise<SarvamAIProvider | null> {
  if (!settings.enabled) return null;
  if (isMockMode(env)) return createProviders(env).sarvam;
  const key = await readSecret(db, parseKeyRing(env.ENCRYPTION_KEYS), 'SARVAM_API_KEY');
  return key === null ? null : createSarvam(key, settings.model);
}

export async function improveCopy(
  provider: SarvamAIProvider,
  input: { cafeName: string; draft: string; language: Language },
): Promise<ImproveCopyResponse> {
  let answer: unknown;
  try {
    answer = await provider.improveCopy(input);
  } catch {
    throw unavailable();
  }
  return cleanDrafts(answer);
}
