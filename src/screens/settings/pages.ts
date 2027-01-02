import type { IconName } from '../../ui/Icon.tsx';

export type SettingsPageId = 'account' | 'schedule' | 'blocks' | 'appearance' | 'layout' | 'tabs' | 'streak' | 'backup';

export interface SettingsPage {
  id: SettingsPageId;
  title: string;
  icon: IconName;
  /** The sections on the page, in order. The first one is the page's own address: /settings?section=<it>. */
  sections: string[];
}

/** Settings as a list of short pages. Every setting lives on exactly one of them. */
export const SETTINGS_PAGES: SettingsPage[] = [
  { id: 'account', title: 'Account and sync', icon: 'shield', sections: ['account', 'sync'] },
  { id: 'schedule', title: 'Schedule', icon: 'calendar', sections: ['schedule'] },
  { id: 'blocks', title: 'Blocks and projects', icon: 'layers', sections: ['blocks', 'projects', 'plan-edits'] },
  { id: 'appearance', title: 'Appearance', icon: 'image', sections: ['appearance', 'theme'] },
  { id: 'layout', title: 'Today screen', icon: 'today', sections: ['layout'] },
  { id: 'tabs', title: 'Tabs and Plan', icon: 'sliders', sections: ['tabs', 'plan'] },
  { id: 'streak', title: 'Streak, sleep and log', icon: 'flame', sections: ['streak', 'sleep', 'blog'] },
  { id: 'backup', title: 'Backup and about', icon: 'doc', sections: ['backup', 'about', 'keyboard', 'quality'] },
];

/** Sections other screens still link to by an older name. */
const ALIAS: Record<string, string> = { github: 'sync' };

export function settingsPath(page: SettingsPage): string {
  return '/settings?section=' + page.sections[0];
}

/** The page a "/settings?section=" link opens and the section to show on it; null for the list of pages. */
export function settingsTarget(section: string | null): { page: SettingsPage; section: string } | null {
  if (!section) return null;
  const id = ALIAS[section] ?? section;
  const page = SETTINGS_PAGES.find((p) => p.sections.includes(id));
  return page ? { page, section: id } : null;
}
