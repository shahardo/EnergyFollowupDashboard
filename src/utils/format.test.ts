import { describe, expect, it } from 'vitest';
import { escapeHtml, fmtPct, ltr, yearRuns } from './format';

describe('fmtPct', () => {
  it('rounds to a whole percent', () => {
    expect(fmtPct(93.4)).toBe('93%');
    expect(fmtPct(103.2)).toBe('103%');
  });
  it('keeps one decimal when a shortfall would round up to 100%', () => {
    expect(fmtPct(99.6)).toBe('99.6%');
    expect(fmtPct(100)).toBe('100%');
  });
});

describe('text helpers', () => {
  it('ltr wraps in an LTR isolate', () => {
    expect(ltr('5 GW')).toBe('⁦5 GW⁩');
  });
  it('escapeHtml neutralises markup', () => {
    expect(escapeHtml('<img src=x onerror="a()">&\'')).toBe('&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
  });
});

describe('yearRuns', () => {
  it('collapses consecutive years into ranges', () => {
    expect(yearRuns([2031, 2032, 2033, 2036])).toBe('2031–2033, 2036');
  });
  it('sorts, drops duplicates and handles empty and single', () => {
    expect(yearRuns([2040, 2038, 2039, 2039])).toBe('2038–2040');
    expect(yearRuns([])).toBe('');
    expect(yearRuns([2030])).toBe('2030');
  });
});
