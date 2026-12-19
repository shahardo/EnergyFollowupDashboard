import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@fontsource-variable/heebo/wght.css';
import './theme/tokens.css';
import { DirectionProvider, MantineProvider } from '@mantine/core';
import { notifications, Notifications } from '@mantine/notifications';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { he } from './i18n/he';
import { linkStores } from './store/linkStores';
import { onStorageFailure } from './store/safeStorage';
import { cssVariablesResolver, theme } from './theme/theme';

// Both persisted stores have hydrated at import; now the supply store starts following the demand preset.
linkStores();

// When the page is wrapped in another document (Artifact), its <html> carries no dir and lang, so they are set here.
document.documentElement.dir = 'rtl';
document.documentElement.lang = 'he';

// An explicit theme choice by the host (data-theme on <html>) overrides the system setting.
const hostTheme = document.documentElement.getAttribute('data-theme');
const forced = hostTheme === 'dark' || hostTheme === 'light' ? hostTheme : undefined;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DirectionProvider initialDirection="rtl">
      <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} defaultColorScheme="auto" forceColorScheme={forced}>
        <Notifications position="bottom-left" />
        <App />
      </MantineProvider>
    </DirectionProvider>
  </StrictMode>,
);

// Browser storage that stops accepting writes (a full quota, blocked storage): the app goes on, so say once that
// changes are no longer kept.
onStorageFailure(() => notifications.show({ color: 'orange', message: he.storage.writeFailed, autoClose: false }));
