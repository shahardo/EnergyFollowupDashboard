import { Button, Group, Paper, Stack, Text, ThemeIcon } from '@mantine/core';
import type { ReactNode } from 'react';
import { he } from '../../i18n/he';

export interface HeaderProps {
  icon: ReactNode;
  color: string;
  title: string;
  description: string;
}

/** אייקון צבעוני, כותרת ותיאור: הראש של כרטיס פעולה ושל שורת האיפוס. */
export function ActionHeader({ icon, color, title, description, size = 36 }: HeaderProps & { size?: number }) {
  return (
    <Group gap="sm" wrap="nowrap" align="flex-start">
      <ThemeIcon variant="light" color={color} size={size} radius="md">
        {icon}
      </ThemeIcon>
      <div style={{ minWidth: 0 }}>
        <Text fw={600} size="sm">
          {title}
        </Text>
        <Text size="xs" c="dimmed">
          {description}
        </Text>
      </div>
    </Group>
  );
}

/** כרטיס פעולה: ראש (אייקון, כותרת, תיאור) ומתחתיו הכפתורים. */
export function Card({ children, ...header }: HeaderProps & { children: ReactNode }) {
  return (
    <Paper withBorder radius="md" p="sm">
      <ActionHeader {...header} />
      <Stack gap={6} mt="sm">
        {children}
      </Stack>
    </Paper>
  );
}

/** שורה עם כותרת קצרה ושני כפתורים: ביקוש | היצע. */
export function PairRow({
  label,
  color,
  variant = 'light',
  onDemand,
  onSupply,
}: {
  label?: string;
  color: string;
  variant?: string;
  onDemand: () => void;
  onSupply: () => void;
}) {
  const t = he.topBar;
  return (
    <Group gap={6} wrap="nowrap">
      {label && (
        <Text size="xs" c="dimmed" w={72} style={{ flexShrink: 0 }}>
          {label}
        </Text>
      )}
      <Button size="xs" variant={variant} color={color} flex={1} onClick={onDemand}>
        {t.demandShort}
      </Button>
      <Button size="xs" variant={variant} color={color} flex={1} onClick={onSupply}>
        {t.supplyShort}
      </Button>
    </Group>
  );
}
