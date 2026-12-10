import { Button, Group, Stack, Text } from '@mantine/core';

interface Props {
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * The content of a confirmation window: the message, and cancel / a red confirm. Inside a Mantine Modal, because confirm() does not work
 * inside an iframe (Artifact).
 */
export function ConfirmBody({ message, confirmLabel, cancelLabel, onConfirm, onCancel }: Props) {
  return (
    <Stack gap="md">
      <Text size="sm">{message}</Text>
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button color="red" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </Group>
    </Stack>
  );
}
