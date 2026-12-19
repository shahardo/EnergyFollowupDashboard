import { describe, expect, it } from 'vitest';
import { iconDataUrl, mixHex } from './iconImage';

describe('iconDataUrl', () => {
  it('is null for a key with no glyph (the caller keeps the colour square)', () => {
    expect(iconDataUrl('nope', '#e8590c', '#ffffff', false, 18)).toBeNull();
  });
});

describe('mixHex', () => {
  it('blends in sRGB and leaves other notations alone', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('red', '#ffffff', 0.5)).toBe('red');
  });
});
