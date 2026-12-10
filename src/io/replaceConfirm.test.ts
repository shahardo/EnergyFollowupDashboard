import { describe, expect, it } from 'vitest';
import { askReplace, useReplaceConfirm } from './replaceConfirm';

describe('askReplace', () => {
  it('resolves with the answer and closes the question', async () => {
    const yes = askReplace('replace?');
    expect(useReplaceConfirm.getState().pending?.message).toBe('replace?');
    useReplaceConfirm.getState().answer(true);
    expect(await yes).toBe(true);
    expect(useReplaceConfirm.getState().pending).toBeNull();

    const no = askReplace('again?');
    useReplaceConfirm.getState().answer(false);
    expect(await no).toBe(false);
  });

  it('a new question answers the open one "no"', async () => {
    const first = askReplace('one');
    const second = askReplace('two');
    expect(await first).toBe(false);
    expect(useReplaceConfirm.getState().pending?.message).toBe('two');
    useReplaceConfirm.getState().answer(true);
    expect(await second).toBe(true);
  });
});
