import { describe, expect, it } from 'vitest';
import { appendLog, displayLog, logText, MAX_LOG_LINES } from './logLines';

const feed = (chunks: string[], max?: number) => chunks.reduce<string[]>((lines, c) => appendLog(lines, c, max), []);

describe('displayLog', () => {
  it('keeps only the last state of a line rewritten with a carriage return', () => {
    expect(displayLog('a\nbar 0%\rbar 50%\rbar 100%\nc')).toBe('a\nbar 100%\nc');
    expect(displayLog('x\r\n')).toBe('x\n');
  });
});

describe('appendLog', () => {
  const raw = 'start\nbar 0%\rbar 50%\rbar 100%\nmiddle line\nend\r\n';

  it('gives the same text as displayLog for any way of cutting the stream', () => {
    for (let cut = 0; cut <= raw.length; cut++) {
      expect(logText(feed([raw.slice(0, cut), raw.slice(cut)]))).toBe(displayLog(raw));
    }
    expect(logText(feed([...raw]))).toBe(displayLog(raw)); // one character at a time
  });

  it('joins a line that arrives in pieces', () => {
    expect(logText(feed(['abc', 'def\nghi']))).toBe('abcdef\nghi');
  });

  it('keeps only the last `max` lines', () => {
    const lines = feed(['1\n2\n3\n4\n5'], 3);
    expect(lines).toEqual(['3', '4', '5']);
    const big = feed([Array.from({ length: MAX_LOG_LINES + 50 }, (_, i) => `l${i}`).join('\n')]);
    expect(big).toHaveLength(MAX_LOG_LINES);
    expect(big[big.length - 1]).toBe(`l${MAX_LOG_LINES + 49}`);
  });

  it('does not change the lines it is given', () => {
    const before = ['a', 'b'];
    const after = appendLog(before, 'c\nd');
    expect(before).toEqual(['a', 'b']);
    expect(after).toEqual(['a', 'bc', 'd']);
  });
});
