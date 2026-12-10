import { describe, expect, it } from 'vitest';
import { deepEqual, forgetSaved, hasUnsavedEdits, markSaved } from './editState';

describe('deepEqual', () => {
  it('compares nested JSON-like values', () => {
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual([], {})).toBe(false);
    expect(deepEqual(null, {})).toBe(false);
  });

  it('treats an undefined field as absent and ignores key order', () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, b: 0 }, { a: 1 })).toBe(false);
  });
});

describe('hasUnsavedEdits', () => {
  const preset = { name: 'p', values: [1, 2] };

  it('compares with the preset until something was loaded or saved', () => {
    expect(hasUnsavedEdits('t:a', structuredClone(preset), preset)).toBe(false);
    expect(hasUnsavedEdits('t:a', { ...preset, values: [1, 3] }, preset)).toBe(true);
  });

  it('compares with what was last loaded or saved, then with the preset again after a reset', () => {
    const fromFile = { name: 'from a file', values: [9] };
    markSaved('t:b', fromFile);
    expect(hasUnsavedEdits('t:b', structuredClone(fromFile), preset)).toBe(false); // opening the next file asks nothing
    expect(hasUnsavedEdits('t:b', { ...fromFile, values: [8] }, preset)).toBe(true);
    forgetSaved('t:b');
    expect(hasUnsavedEdits('t:b', structuredClone(preset), preset)).toBe(false);
    expect(hasUnsavedEdits('t:b', fromFile, preset)).toBe(true);
  });

  it('keeps a copy, so later edits of the saved object do not move the reference', () => {
    const value = { name: 'x', values: [1] };
    markSaved('t:c', value);
    value.values.push(2);
    expect(hasUnsavedEdits('t:c', value, preset)).toBe(true);
  });
});
