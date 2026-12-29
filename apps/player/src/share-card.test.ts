import { describe, expect, it } from 'vitest';
import { shareCopy } from './share-card';

describe('shareCopy', () => {
  it('names the cafe and links its page, and nothing else', () => {
    expect(shareCopy('Chai Corner', 'https://play.example/chai-corner')).toEqual({
      lead: 'I won at',
      shareText: 'I won at Chai Corner on PhirSe. Play here: https://play.example/chai-corner',
    });
  });
});
