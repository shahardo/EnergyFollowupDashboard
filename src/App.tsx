import { AppShell, Center, Container, Loader, Overlay, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { lazy, Suspense, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { ExportDialog } from './components/layout/ExportDialog';
import { ReplaceConfirm } from './components/layout/ReplaceConfirm';
import { TopBar } from './components/layout/TopBar';
import topBarClasses from './components/layout/TopBar.module.css';
import { he } from './i18n/he';
import { useScenarioActions } from './io/useScenarioActions';
import { useApiStore } from './store/apiStore';
import { takeRepaired } from './store/persistRecovery';
import { useUiStore } from './store/uiStore';
import { PlanPage } from './pages/PlanPage';

// The plan tab is where the app opens, so it is in the main bundle; the other tabs load when first visited.
const PriorityPage = lazy(() => import('./pages/PriorityPage').then((m) => ({ default: m.PriorityPage })));
const TrackingPage = lazy(() => import('./pages/TrackingPage').then((m) => ({ default: m.TrackingPage })));
const TrilemmaPage = lazy(() => import('./pages/TrilemmaPage').then((m) => ({ default: m.TrilemmaPage })));
const OptimizePage = lazy(() => import('./pages/OptimizePage').then((m) => ({ default: m.OptimizePage })));

/** The old /pyramid address: the trilemma tab in 3D view. */
function PyramidRedirect() {
  useEffect(() => useUiStore.getState().setTrilemmaView('3d'), []);
  return <Navigate to="/trilemma" replace />;
}

/** The old /scenarios tab was merged into the plan tab as its demand-limited supply mode: open the plan in that mode. */
function ScenariosRedirect() {
  useEffect(() => useUiStore.getState().setSupplyLimit('limited'), []);
  return <Navigate to="/plan" replace />;
}

/**
 * Dragging a scenario file anywhere in the window opens it. Returns true while dragging (for the "drop here" layer).
 * Counts dragenter / dragleave events instead of checking relatedTarget, which is always null in Safari.
 */
function useFileDrop() {
  const { openFile } = useScenarioActions();
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    // Without preventDefault on dragover the browser does not allow a drop.
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file) openFile(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [openFile]);
  return dragging;
}

/** The app frame: the top bar, the pages by route, the export dialog and the drag layer. */
function Shell() {
  const { pathname } = useLocation();
  const dragging = useFileDrop();
  // The server is optional: check once whether it is available (adds the optimisation tab and saving to the server).
  const apiStatus = useApiStore((s) => s.status);
  // The route exists during the check too, so a direct link to #/optimize does not switch to another tab before the server answers.
  const demo = useApiStore((s) => s.demo);
  // Switching the look remounts the page, so the charts (canvas colours) are drawn again in the new look.
  const look = useUiStore((s) => s.look);
  const optimizeRoute = apiStatus !== 'offline' || demo;
  useEffect(() => {
    void useApiStore.getState().check();
  }, []);
  // Saved data that was invalid was repaired while the stores loaded: say so once.
  useEffect(() => {
    if (takeRepaired().length > 0) notifications.show({ color: 'yellow', message: he.recovery.repaired, autoClose: 10000 });
  }, []);
  return (
    <AppShell header={{ height: 'auto' }} padding="md">
      <AppShell.Header className={topBarClasses.header} pos={{ base: 'static', sm: 'sticky' }}>
        <TopBar />
      </AppShell.Header>
      <AppShell.Main pt="var(--main-pt)" className={topBarClasses.page}>
        <span className={topBarClasses.build}>{he.topBar.build(__APP_VERSION__, __BUILD_DATE__, __BUILD_TIME__)}</span>
        <Container size="xl" px={0}>
          <ErrorBoundary key={look} resetKey={pathname}>
          <Suspense
            fallback={
              <Center py="xl">
                <Loader size="sm" />
              </Center>
            }
          >
          <Routes>
            <Route path="/plan" element={<PlanPage />} />
            {/* The old addresses of the demand and supply screens redirect to the combined planning page */}
            <Route path="/demand" element={<Navigate to="/plan" replace />} />
            <Route path="/supply" element={<Navigate to="/plan" replace />} />
            {/* The "scenario planning" tab was merged into the plan tab: the "limited to demand" supply mode */}
            <Route path="/scenarios" element={<ScenariosRedirect />} />
            <Route path="/priority" element={<PriorityPage />} />
            <Route path="/tracking" element={<TrackingPage />} />
            <Route path="/trilemma" element={<TrilemmaPage />} />
            {/* The pyramid tab was merged into the trilemma tab: the old address opens it in 3D view */}
            <Route path="/pyramid" element={<PyramidRedirect />} />
            {optimizeRoute && <Route path="/optimize" element={<OptimizePage />} />}
            <Route path="*" element={<Navigate to="/plan" replace />} />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        </Container>
      </AppShell.Main>
      <ExportDialog />
      <ReplaceConfirm />
      {dragging && (
        <Overlay fixed center backgroundOpacity={0.5} blur={2} zIndex={500}>
          <Text c="white" fz="xl" fw={700}>
            {he.files.dropHint}
          </Text>
        </Overlay>
      )}
    </AppShell>
  );
}

/** The app root: hash routes (works from a static file and inside an iframe). */
export default function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
