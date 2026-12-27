import { describe, expect, it } from 'vitest';
import { storyCopy } from './share-card';

describe('storyCopy', () => {
  it('names only the cafe', () => {
    expect(storyCopy('Chai Corner')).toEqual({
      lead: 'I won at',
      footer: 'Play PhirSe at your cafe',
      shareText: 'I won at Chai Corner on PhirSe',
    });
  });


});
