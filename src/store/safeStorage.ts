import { createJSONStorage, type StateStorage } from 'zustand/middleware';

/** localStorage שלא זורק שגיאה: אם הגישה נכשלת (מצב פרטי, אחסון חסום), האפליקציה ממשיכה לעבוד בלי שמירה. */
const safe: StateStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* מתעלמים */
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* מתעלמים */
    }
  },
};

/** Writes one value through the safe storage (a failure is ignored). */
export function safeSetItem(k: string, v: string): void {
  void safe.setItem(k, v);
}

/** אחסון JSON לחנויות Zustand, מעל localStorage הבטוח. */
/** Removes one value through the safe storage (a failure is ignored). */
export function safeRemoveItem(k: string): void {
  void safe.removeItem(k);
}

export const safeJSONStorage = createJSONStorage(() => safe);
