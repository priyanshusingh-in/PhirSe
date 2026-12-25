import { afterEach, describe, expect, it } from 'vitest';
import { chosenLanguage, LANGUAGE_KEY } from './language';

afterEach(() => {
  sessionStorage.clear();
});

describe('chosenLanguage', () => {
  it('is English until the player chooses Hindi', () => {
    expect(chosenLanguage()).toBe('en');
  });

  it('reads the choice kept in session storage', () => {
    sessionStorage.setItem(LANGUAGE_KEY, 'hi');
    expect(chosenLanguage()).toBe('hi');
  });

  it('treats any other stored value as English', () => {
    sessionStorage.setItem(LANGUAGE_KEY, 'fr');
    expect(chosenLanguage()).toBe('en');
  });

  it('falls back to the cafe language until the player chooses', () => {
    expect(chosenLanguage('hi')).toBe('hi');
    expect(chosenLanguage('hinglish')).toBe('en');
  });

  it('a stored choice wins over the cafe language', () => {
    sessionStorage.setItem(LANGUAGE_KEY, 'en');
    expect(chosenLanguage('hi')).toBe('en');
  });
});
