import { describe, expect, it } from 'vitest';
import { themeColors, tooltipStyle } from '../components/charts/echartsCore';
import { DEFAULT_LOOK, LOOKS } from './look';

describe('looks', () => {
  it('has the two looks, violet the default', () => {
    expect([...LOOKS].sort()).toEqual(['flat', 'violet']);
    expect(DEFAULT_LOOK).toBe('violet');
  });

  it('gives the charts different chrome per look, and the same shape', () => {
    for (const dark of [false, true]) {
      const flat = themeColors(dark, 'flat');
      const violet = themeColors(dark, 'violet');
      expect(Object.keys(flat)).toEqual(Object.keys(violet));
      expect(flat.text).not.toBe(violet.text);
      expect(tooltipStyle(dark, 'flat').backgroundColor).toBe(flat.bg);
    }
  });

  it('draws charts in the default look when no document says otherwise', () => {
    expect(themeColors(false).text).toBe(themeColors(false, DEFAULT_LOOK).text);
  });
});
