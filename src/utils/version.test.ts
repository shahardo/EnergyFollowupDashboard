import { describe, expect, it } from 'vitest';
import { formatVersion } from '../../scripts/version.mjs';

describe('formatVersion', () => {
  it('pads the PR number to three digits', () => {
    expect(formatVersion('0.2', 0, false)).toBe('0.2.001');
    expect(formatVersion('0.2', 41, true)).toBe('0.2.041');
    expect(formatVersion('1.0', 1234, true)).toBe('1.0.1234');
  });

  it('gives a branch build the number its merge will have', () => {
    expect(formatVersion('0.2', 3, false)).toBe(formatVersion('0.2', 4, true));
  });
});
