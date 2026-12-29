// The copy helper (spec 5.3). The model sees only the cafe's public name, the draft and the language.
import {
  CAMPAIGN_MESSAGE_MAX,
  improveCopyResponseSchema,
  translateResponseSchema,
  type ImproveCopyResponse,
  type Language,
  type SarvamSettings,
  type TranslateRequest,
  type TranslateResponse,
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

/** Model text with links and markup removed. */
const clean = (text: string) =>
  text
    .replace(/<[^>]*>/g, ' ')
    .replace(/(https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Strip links and markup from each draft, then refuse the whole answer if any draft breaks a rule. */
export function cleanDrafts(answer: unknown): ImproveCopyResponse {
  const parsed = improveCopyResponseSchema.safeParse(answer);
  if (!parsed.success) throw unavailable();
  const drafts = parsed.data.drafts.map(({ style, text }) => ({ style, text: clean(text) }));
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

export async function translateOffer(provider: SarvamAIProvider, input: TranslateRequest): Promise<TranslateResponse> {
  let answer: { text: string };
  try {
    answer = await provider.translate(input);
  } catch {
    throw new AppError('AI_UNAVAILABLE', 'Translation is not available right now. Send your own text.');
  }
  // The same cleaning as a draft; a translation that grew past the limit is refused, not cut.
  const parsed = translateResponseSchema.safeParse({ text: clean(answer.text) });
  if (!parsed.success) {
    throw new AppError('AI_UNAVAILABLE', 'The translation came out empty or too long. Shorten your message and try again.');
  }
  return parsed.data;
}
