import { describe, expect, it } from 'vitest';

import { longDay } from './dates';

describe('longDay', () => {
  it('writes a stored day as a long date, as the player app does', () => {
    expect(longDay('2027-01-24')).toBe('24 January 2027');
    expect(longDay('2027-03-01')).toBe('1 March 2027');
  });
});
