import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, setApiToken, setDemoApi, type Health } from '../api/client';
import { safeJSONStorage } from './safeStorage';

interface ApiState {
  /** unknown until the first check; online only when our server answered. */
  status: 'unknown' | 'online' | 'offline';
  health: Health | null;
  /** Debug option: show the optimisation tab with demo data when there is no server (kept in this browser). */
  demo: boolean;
  setDemo: (on: boolean) => void;
  /** The run token (kept in this browser only). */
  token: string;
  setToken: (t: string) => void;
  /** Checks the server (once on load; can be repeated). */
  check: () => Promise<void>;
}

/** Whether the optimisation tab runs on demo data: the option is on and there is no real server to ask. */
export const isDemoActive = (s: Pick<ApiState, 'demo' | 'status'>) => s.demo && s.status !== 'online';

/** Points the client at the demo data or the server, as the state says. */
const syncDemo = (s: Pick<ApiState, 'demo' | 'status'>) => setDemoApi(isDemoActive(s));

/** The state of the optional server, the write token and the demo option. */
export const useApiStore = create<ApiState>()(
  persist(
    (set, get) => ({
      status: 'unknown',
      health: null,
      demo: false,
      setDemo: (demo) => {
        set({ demo });
        syncDemo(get());
      },
      token: '',
      setToken: (token) => {
        setApiToken(token || null);
        set({ token });
      },
      check: async () => {
        const health = await api.health();
        set({ health, status: health ? 'online' : 'offline' });
        syncDemo(get());
      },
    }),
    {
      name: 'energy-dashboard/api',
      storage: safeJSONStorage,
      version: 1,
      partialize: (st) => ({ token: st.token, demo: st.demo }),
      merge: (persisted, current) => {
        const saved = persisted as { token?: unknown; demo?: unknown } | undefined;
        const token = typeof saved?.token === 'string' ? saved.token : '';
        const demo = saved?.demo === true;
        setApiToken(token || null);
        syncDemo({ demo, status: current.status });
        return { ...current, token, demo };
      },
    },
  ),
);
