import { afterEach, describe, expect, it, vi } from 'vitest';
import { baselineDemand, baselineProjects, baselineSupply } from '../data/baseline';
import { parseScenarioText, ScenarioFileError, serialize, settleOnFocus } from './scenarioFiles';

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
