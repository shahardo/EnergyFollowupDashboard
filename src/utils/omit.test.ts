import { describe, expect, it } from 'vitest';
import { omit } from './omit';

describe('omit', () => {
  it('drops the named keys and keeps the rest', () => {
    expect(omit({ a: 1, b: 2, c: 3 }, 'a', 'c')).toEqual({ b: 2 });
    expect(omit({ a: 1, b: undefined }, 'a')).toEqual({ b: undefined });
  });

  it('does not change its argument and ignores a missing key', () => {
    const o: { a: number; b?: number } = { a: 1 };
    expect(omit(o, 'b')).toEqual({ a: 1 });
    expect(omit(o, 'b')).not.toBe(o);
    expect(o).toEqual({ a: 1 });
  });
});
