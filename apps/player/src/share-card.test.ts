import { describe, expect, it } from 'vitest';
import { storyCopy } from './share-card';

describe('storyCopy', () => {
  it('names only the cafe in English', () => {
    expect(storyCopy('Chai Corner', 'en')).toEqual({
      lead: 'I won at',
      footer: 'Play PhirSe at your cafe',
      shareText: 'I won at Chai Corner on PhirSe',
    });
  });

  it('writes the share text in Hindi', () => {
    expect(storyCopy('Chai Corner', 'hi').shareText).toBe('मैंने Chai Corner पर PhirSe में जीता');
  });
});
