import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, setApiToken, type Health } from '../api/client';
import { safeJSONStorage } from './safeStorage';

interface ApiState {
  /** unknown until the first check; online only when our server answered. */
  status: 'unknown' | 'online' | 'offline';
  health: Health | null;
  /** The run token (kept in this browser only). */
  token: string;
  setToken: (t: string) => void;
  /** Checks the server (once on load; can be repeated). */
  check: () => Promise<void>;
}

/** The state of the optional server, and the write token. */
export const useApiStore = create<ApiState>()(
  persist(
    (set) => ({
      status: 'unknown',
      health: null,
      token: '',
      setToken: (token) => {
        setApiToken(token || null);
        set({ token });
      },
      check: async () => {
        const health = await api.health();
        set({ health, status: health ? 'online' : 'offline' });
      },
    }),
    {
      name: 'energy-dashboard/api',
      storage: safeJSONStorage,
      version: 1,
      partialize: (st) => ({ token: st.token }),
      merge: (persisted, current) => {
        const t = (persisted as { token?: unknown } | undefined)?.token;
        const token = typeof t === 'string' ? t : '';
        setApiToken(token || null);
        return { ...current, token };
      },
    },
  ),
);
