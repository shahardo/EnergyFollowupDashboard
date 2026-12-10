import { afterEach, describe, expect, it, vi } from 'vitest';
import { baselineDemand, baselineProjects, baselineSupply } from '../data/baseline';
import { assertFileSize, FileTooLargeError, MAX_FILE_BYTES } from './fileLimits';
import { parseScenarioText, safeFileStem, ScenarioFileError, serialize, settleOnFocus } from './scenarioFiles';

describe('scenario files', () => {
  it('round-trips demand and supply', () => {
    expect(parseScenarioText(serialize('demand', baselineDemand))).toEqual({ kind: 'demand', data: baselineDemand });
    expect(parseScenarioText(serialize('supply', baselineSupply))).toEqual({ kind: 'supply', data: baselineSupply });
    expect(parseScenarioText(serialize('projects', baselineProjects))).toEqual({ kind: 'projects', data: baselineProjects });
  });
  it('rejects invalid JSON, wrong version and bad data', () => {
    expect(() => parseScenarioText('{')).toThrow(ScenarioFileError);
    expect(() => parseScenarioText(JSON.stringify({ schema: 'x/v9', kind: 'demand' }))).toThrow(/גרסת/);
    const bad = JSON.parse(serialize('demand', baselineDemand));
    bad.data.sectors[0].loadFactor = 3;
    expect(() => parseScenarioText(JSON.stringify(bad))).toThrow(/loadFactor/);
    const badProject = JSON.parse(serialize('projects', baselineProjects));
    badProject.data.projects[0].plannedEnd = '2000-01-01';
    expect(() => parseScenarioText(JSON.stringify(badProject))).toThrow(/plannedEnd/);
  });
});

describe('settleOnFocus', () => {
  afterEach(() => vi.useRealTimers());

  it('cancels when the window regains focus and nothing arrives', () => {
    vi.useFakeTimers();
    const win = new EventTarget();
    const onCancel = vi.fn();
    settleOnFocus(win, onCancel, 1000);
    win.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(999);
    expect(onCancel).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('does not cancel once stopped (the file arrived)', () => {
    vi.useFakeTimers();
    const win = new EventTarget();
    const onCancel = vi.fn();
    const stop = settleOnFocus(win, onCancel, 1000);
    win.dispatchEvent(new Event('focus'));
    stop();
    vi.advanceTimersByTime(5000);
    win.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(5000);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('does nothing before the window regains focus', () => {
    vi.useFakeTimers();
    const onCancel = vi.fn();
    settleOnFocus(new EventTarget(), onCancel, 1000);
    vi.advanceTimersByTime(60_000);
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('safeFileStem', () => {
  it('replaces path and wildcard characters and keeps ordinary names', () => {
    expect(safeFileStem('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j');
    expect(safeFileStem('תרחיש ביקוש (2050)')).toBe('תרחיש ביקוש (2050)');
  });

  it('strips control characters, trailing dots and spaces', () => {
    expect(safeFileStem('a\u0000b\u001fc\u007f')).toBe('a b c');
    expect(safeFileStem('name. . ')).toBe('name');
    expect(safeFileStem('...')).toBe('export');
    expect(safeFileStem('\u0001\u0002', 'fallback')).toBe('fallback');
  });

  it('cuts to 100 characters', () => {
    expect(safeFileStem('x'.repeat(250))).toHaveLength(100);
    expect(safeFileStem('x'.repeat(99) + ' tail')).toBe('x'.repeat(99));
  });

  it('prefixes the names Windows reserves, with or without an extension', () => {
    for (const n of ['CON', 'nul', 'Aux', 'COM1', 'lpt9', 'PRN.demand', 'con.txt']) expect(safeFileStem(n), n).toBe(`_${n}`);
    for (const n of ['CONSOLE', 'COM10', 'nulls', 'my.con']) expect(safeFileStem(n), n).toBe(n);
  });
});

describe('assertFileSize', () => {
  it('lets a normal file through and refuses one over 25 MB with a Hebrew message', () => {
    expect(() => assertFileSize(300_000)).not.toThrow();
    expect(() => assertFileSize(MAX_FILE_BYTES)).not.toThrow();
    expect(() => assertFileSize(MAX_FILE_BYTES + 1)).toThrow(FileTooLargeError);
    expect(() => assertFileSize(MAX_FILE_BYTES + 1)).toThrow(/25/);
  });
});
