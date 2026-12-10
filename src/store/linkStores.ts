import { useDemandStore } from './demandStore';
import { useSupplyStore } from './supplyStore';

let unlink: (() => void) | null = null;

/**
 * Makes the supply store follow the demand store's chosen preset (switching the demand scenario shows the same policy's
 * version for it). It is called once from `main.tsx`, after both persisted stores have hydrated, so importing a store
 * has no side effect. Idempotent: a second call returns the same unlink function and subscribes nothing.
 */
export function linkStores(): () => void {
  if (unlink) return unlink;
  const off = useDemandStore.subscribe((s, prev) => {
    if (s.active !== prev.active) useSupplyStore.getState().setDemandPreset(s.active);
  });
  // A hydrated demand preset that differs from the supply store's is brought in line right away.
  useSupplyStore.getState().setDemandPreset(useDemandStore.getState().active);
  unlink = () => {
    off();
    unlink = null;
  };
  return unlink;
}
