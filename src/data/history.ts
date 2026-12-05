import energySystem from './energySystem.json';

/** The last history year (`energySystem.historyUntil`): the OSeMOSYS model and the gas filler hold the years up to it. */
export const HISTORY_UNTIL: number = energySystem.historyUntil;
