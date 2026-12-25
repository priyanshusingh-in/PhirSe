import type { ConsentLanguage, Language } from '@phirse/shared';

// The choice must outlive the full-page trip to Google and back.
export const LANGUAGE_KEY = 'phirse_language';

/** The player's choice for this session. Until they choose, the cafe's language; a cafe in Hinglish gets English screens. */
export const chosenLanguage = (cafeLanguage: Language = 'en'): ConsentLanguage => {
  const language = sessionStorage.getItem(LANGUAGE_KEY) ?? cafeLanguage;
  return language === 'hi' ? 'hi' : 'en';
};
