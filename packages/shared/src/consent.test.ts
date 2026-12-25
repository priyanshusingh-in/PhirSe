import { describe, expect, it } from 'vitest';
import { CONSENT_TEXTS, CONSENT_VERSION, PRIVACY_NOTICE, type ConsentLanguage } from './index';

const LANGUAGES: ConsentLanguage[] = ['en', 'hi'];

/** A short number that changes when any word of a consent text or the notice changes. */
function fingerprint(): number {
  const words = LANGUAGES.map((language) => [
    { ...CONSENT_TEXTS[language], cafe: CONSENT_TEXTS[language].cafe('Cafe') },
    PRIVACY_NOTICE[language],
  ]);
  let hash = 5381;
  for (const letter of JSON.stringify(words)) hash = (Math.imul(hash, 33) + letter.charCodeAt(0)) >>> 0;
  return hash;
}

describe('consent texts', () => {
  it('uses the wording the spec locks, in English', () => {
    expect(CONSENT_TEXTS.en.cafe('Kulhad Cafe')).toBe(
      'I agree to receive offers and voucher updates from Kulhad Cafe via PhirSe, by email.',
    );
    expect(CONSENT_TEXTS.en.network).toBe(
      'I agree to receive exclusive food & cafe offers from other partner cafes on PhirSe, by email.',
    );
    expect(CONSENT_TEXTS.en.age).toBe(
      'By continuing, I confirm I am 18+ years old and accept the Privacy Notice.',
    );
  });

  it('has every text and every section of the notice in both languages', () => {
    expect(Object.keys(CONSENT_TEXTS.hi)).toEqual(Object.keys(CONSENT_TEXTS.en));
    expect(PRIVACY_NOTICE.hi).toHaveLength(PRIVACY_NOTICE.en.length);
    for (const language of LANGUAGES) {
      expect(CONSENT_TEXTS[language].cafe('Kulhad Cafe')).toContain('Kulhad Cafe');
      for (const section of PRIVACY_NOTICE[language]) {
        expect(section.heading).not.toBe('');
        expect(section.body).not.toBe('');
      }
    }
  });

  it('gets a new version whenever a word changes', () => {
    // If this fails you changed a text: set CONSENT_VERSION to today's date, then update both values here.
    expect([CONSENT_VERSION, fingerprint()]).toEqual(['2026-12-25.3', 995364061]);
  });
});
