import { describe, expect, it } from 'vitest';
import { jsonDeepEqual } from './games.ts';

describe('jsonDeepEqual', () => {
  it('treats equal objects with different key order as equal', () => {
    expect(jsonDeepEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(jsonDeepEqual({ a: { x: 1, y: 2 }, b: 3 }, { b: 3, a: { y: 2, x: 1 } })).toBe(true);
  });

  it('compares nested objects and arrays by value', () => {
    expect(jsonDeepEqual({ a: [{ b: [1, { c: 2 }] }] }, { a: [{ b: [1, { c: 2 }] }] })).toBe(true);
    expect(jsonDeepEqual({ a: [{ b: [1, { c: 2 }] }] }, { a: [{ b: [1, { c: 3 }] }] })).toBe(false);
  });

  it('treats array order as significant', () => {
    expect(jsonDeepEqual([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(jsonDeepEqual([1, 2, 3], [3, 2, 1])).toBe(false);
    expect(jsonDeepEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });

  it('does not equate different types or lengths', () => {
    expect(jsonDeepEqual(1, '1')).toBe(false);
    expect(jsonDeepEqual({ a: 1 }, { a: '1' })).toBe(false);
    expect(jsonDeepEqual([1], [1, 2])).toBe(false);
    expect(jsonDeepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(jsonDeepEqual([], {})).toBe(false);
  });

  it('treats null as a real value, not as missing', () => {
    expect(jsonDeepEqual(null, null)).toBe(true);
    expect(jsonDeepEqual({ a: null }, { a: null })).toBe(true);
    expect(jsonDeepEqual({ a: null }, {})).toBe(false);
    expect(jsonDeepEqual({}, { a: null })).toBe(false);
    expect(jsonDeepEqual(null, {})).toBe(false);
  });

  it('equates {} with {} and primitives with themselves', () => {
    expect(jsonDeepEqual({}, {})).toBe(true);
    expect(jsonDeepEqual(2, 2)).toBe(true);
    expect(jsonDeepEqual('x', 'x')).toBe(true);
    expect(jsonDeepEqual(true, true)).toBe(true);
    expect(jsonDeepEqual(2, 3)).toBe(false);
  });
});
