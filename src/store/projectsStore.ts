import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { baselineProjects } from '../data/baseline';
import { migrateProjectsV1 } from '../io/migrateV1';
import { ProjectSchema, ProjectsDataSchema, type Project, type ProjectsData } from '../schema';
import { ProjectsDataSchemaV1 } from '../schema/v1';
import { backupRaw, markRepaired, repairList, repairObject } from './persistRecovery';
import { safeJSONStorage } from './safeStorage';

/** The list of tracking Gantt tasks, and the actions on it. */
interface ProjectsState {
  data: ProjectsData;
  /** Adds a new project, or replaces the project with the same id. */
  upsertProject: (p: Project) => void;
  deleteProject: (id: string) => void;
  setAsOf: (asOf: string) => void;
  setData: (d: ProjectsData) => void;
  rename: (name: string) => void;
  reset: () => void;
}

/** The tasks store (kept in localStorage, version 3). */
export const useProjectsStore = create<ProjectsState>()(
  persist(
    (set) => ({
      data: structuredClone(baselineProjects),
      upsertProject: (p) =>
        set((st) => {
          const exists = st.data.projects.some((x) => x.id === p.id);
          const projects = exists ? st.data.projects.map((x) => (x.id === p.id ? p : x)) : [...st.data.projects, p];
          return { data: { ...st.data, projects } };
        }),
      deleteProject: (id) =>
        set((st) => ({ data: { ...st.data, projects: st.data.projects.filter((x) => x.id !== id) } })),
      setAsOf: (asOf) => set((st) => ({ data: { ...st.data, asOf } })),
      setData: (data) => set({ data }),
      rename: (name) => set((st) => ({ data: { ...st.data, name } })),
      reset: () => set({ data: structuredClone(baselineProjects) }),
    }),
    {
      name: 'energy-dashboard/projects',
      storage: safeJSONStorage,
      // Version 3: sample strategic tasks through 2050; an older state returns to the new list.
      // Version 4: new sources; a version-3 list is kept, and sources that have no task get the sample tasks.
      // Version 5: SI units (progress as a fraction, power in W); a version 3–4 list is converted.
      version: 5,
      migrate: (persisted, version) => {
        if (version >= 5) return persisted;
        const old = ProjectsDataSchemaV1.safeParse((persisted as Partial<ProjectsState>)?.data);
        if (version < 3 || !old.success) return { data: structuredClone(baselineProjects) };
        const data = migrateProjectsV1(old.data);
        if (version >= 4) return { data };
        const have = new Set(data.projects.map((p) => p.channel));
        const ids = new Set(data.projects.map((p) => p.id));
        const added = baselineProjects.projects.filter((p) => !have.has(p.channel) && !ids.has(p.id));
        return { data: { ...data, projects: [...data.projects, ...structuredClone(added)] } };
      },
      partialize: (st) => ({ data: st.data }),
      merge: (persisted, current) => {
        const raw = (persisted as Partial<ProjectsState> | undefined)?.data;
        if (raw === undefined) return current;
        const parsed = ProjectsDataSchema.safeParse(raw);
        if (parsed.success) return { ...current, data: parsed.data };
        // One bad field or task costs only itself: the other tasks are kept, the bad ones dropped.
        const projects = repairList(ProjectSchema, (raw as { projects?: unknown } | null)?.projects).items;
        const fixed = repairObject(ProjectsDataSchema, { ...(raw as object), projects }, current.data);
        backupRaw('energy-dashboard/projects', persisted);
        markRepaired('projects');
        return { ...current, data: fixed.value ?? current.data };
      },
    },
  ),
);
