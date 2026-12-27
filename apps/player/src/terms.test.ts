import { describe, expect, it } from 'vitest';
import { openTerms } from './terms';

describe('openTerms', () => {
  it('shows the player terms with a way to the privacy page', () => {
    const root = document.createElement('div');
    openTerms(root);

    expect(root.querySelector('h1')?.textContent).toBe('Terms');
    expect(root.textContent).toContain('You must be 18 or older.');
    expect(root.querySelector('a[href="/privacy"]')).not.toBeNull();
  });
});
