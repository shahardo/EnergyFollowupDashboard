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

/** הכתובת הישנה /pyramid: טאב הטרילמה בתצוגת 3D. */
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
 * גרירת קובץ תרחיש לכל מקום בחלון פותחת אותו. מחזיר true בזמן גרירה (לשכבת "שחררו כאן").
 * סופרים כניסות ויציאות (dragenter / dragleave) במקום לבדוק relatedTarget, שבספארי תמיד null.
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
    // בלי preventDefault ב-dragover הדפדפן לא מאפשר שחרור.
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

/** מסגרת האפליקציה: הסרגל העליון, הדפים לפי הנתיב, חלון הייצוא ושכבת הגרירה. */
function Shell() {
  const { pathname } = useLocation();
  const dragging = useFileDrop();
  // השרת אופציונלי: בודקים פעם אחת אם הוא זמין (מוסיף את טאב האופטימיזציה ואת השמירה בשרת).
  const apiStatus = useApiStore((s) => s.status);
  // הנתיב קיים גם בזמן הבדיקה, כדי שכתובת ישירה ל-#/optimize לא תעבור לטאב אחר לפני שהשרת ענה.
  const optimizeRoute = apiStatus !== 'offline';
  useEffect(() => {
    void useApiStore.getState().check();
  }, []);
  // Saved data that was invalid was repaired while the stores loaded: say so once.
  useEffect(() => {
    if (takeRepaired().length > 0) notifications.show({ color: 'yellow', message: he.recovery.repaired, autoClose: 10000 });
  }, []);
  return (
    <AppShell header={{ height: 'auto' }} padding="md">
      <AppShell.Header pos={{ base: 'static', sm: 'sticky' }}>
        <TopBar />
      </AppShell.Header>
      <AppShell.Main pt="md" className={topBarClasses.page}>
        <span className={topBarClasses.build}>{he.topBar.build(__APP_VERSION__, __BUILD_DATE__, __BUILD_TIME__)}</span>
        <Container size="xl" px={0}>
          <ErrorBoundary resetKey={pathname}>
          <Suspense
            fallback={
              <Center py="xl">
                <Loader size="sm" />
              </Center>
            }
          >
          <Routes>
            <Route path="/plan" element={<PlanPage />} />
            {/* הכתובות הישנות של מסכי הביקוש וההיצע מפנות לדף התכנון המשולב */}
            <Route path="/demand" element={<Navigate to="/plan" replace />} />
            <Route path="/supply" element={<Navigate to="/plan" replace />} />
            {/* הטאב "תכנון תרחישים" אוחד עם טאב התכנון: מצב ההיצע "מוגבל לביקוש" */}
            <Route path="/scenarios" element={<ScenariosRedirect />} />
            <Route path="/priority" element={<PriorityPage />} />
            <Route path="/tracking" element={<TrackingPage />} />
            <Route path="/trilemma" element={<TrilemmaPage />} />
            {/* טאב הפירמידות אוחד עם טאב הטרילמה: הכתובת הישנה פותחת אותו בתצוגת 3D */}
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

/** שורש האפליקציה: נתיבים ב-hash (עובד גם מקובץ סטטי וגם בתוך iframe). */
export default function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
