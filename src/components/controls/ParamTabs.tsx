import { Tabs } from '@mantine/core';
import type { ReactNode } from 'react';
import classes from './ParamTabs.module.css';

/** One tab of a parameter panel. */
export interface ParamTab {
  value: string;
  label: string;
  content: ReactNode;
}

/**
 * The tabs of a row's parameter panel: real tabs (an outlined active tab that joins the panel below it), all on one
 * line. With a single tab the tab bar is left out.
 */
export function ParamTabs({ tabs }: { tabs: ParamTab[] }) {
  return (
    <Tabs defaultValue={tabs[0]?.value} variant="outline" classNames={{ list: classes.list, tab: classes.tab }}>
      {tabs.length > 1 && (
        <Tabs.List>
          {tabs.map((tab) => (
            <Tabs.Tab key={tab.value} value={tab.value}>
              {tab.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      )}
      {tabs.map((tab) => (
        <Tabs.Panel key={tab.value} value={tab.value} pt="sm">
          {tab.content}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
