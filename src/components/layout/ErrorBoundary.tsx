import { Alert, Button, Code, Group, Stack, Text } from '@mantine/core';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { he } from '../../i18n/he';
import { safeRemoveItem } from '../../store/safeStorage';
import { ConfirmBody } from './ConfirmBody';
import { boundaryShouldReset, boundaryStateFromError, resetSavedData } from './errorReset';

interface Props {
  children: ReactNode;
  /** When this changes (the route, the run on display) a shown error is cleared, so leaving the broken screen recovers. */
  resetKey?: string;
  /** A smaller fallback, for a part of a page (the optimisation charts). */
  compact?: boolean;
}

interface State {
  error: Error | null;
  /** The reset-saved-data question is open. */
  confirming: boolean;
}

/**
 * Catches a render-time error below it and shows a Hebrew fallback with "reload" and "reset saved data" instead of a
 * blank page. The confirmation is inline (no `window.confirm`, which does not work in the embedded iframe).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, confirming: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return boundaryStateFromError(error);
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The one console use in the app: a swallowed render error would otherwise leave nothing to debug with.
    console.error('render error caught by the error boundary', error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.error && boundaryShouldReset(prev.resetKey, this.props.resetKey)) {
      this.setState({ error: null, confirming: false });
    }
  }

  private reset = () => {
    resetSavedData(safeRemoveItem);
    window.location.reload();
  };

  render(): ReactNode {
    const { error, confirming } = this.state;
    if (!error) return this.props.children;
    const t = he.errorBoundary;
    return (
      <Alert color="red" title={t.title} p={this.props.compact ? 'sm' : 'md'} role="alert">
        <Stack gap="sm">
          <Text size="sm">{t.message}</Text>
          <Code block style={{ direction: 'ltr', whiteSpace: 'pre-wrap' }} aria-label={t.details}>
            {error.message}
          </Code>
          {confirming ? (
            <ConfirmBody
              message={t.resetConfirm}
              confirmLabel={t.resetConfirmLabel}
              cancelLabel={t.cancel}
              onConfirm={this.reset}
              onCancel={() => this.setState({ confirming: false })}
            />
          ) : (
            <Group gap="xs">
              <Button size="xs" onClick={() => window.location.reload()}>
                {t.reload}
              </Button>
              <Button size="xs" variant="default" color="red" onClick={() => this.setState({ confirming: true })}>
                {t.reset}
              </Button>
            </Group>
          )}
        </Stack>
      </Alert>
    );
  }
}
