import type { App } from 'obsidian';

/**
 * Obsidian's settings window. It is not part of the public API, so any of its
 * functions may be missing or change.
 */
interface SettingsWindow {
  open?: () => void;
  openTabById?: (id: string) => unknown;
  /** Opens a page within a tab (since Obsidian 1.15). */
  openPagePath?: (tab: string, pages: string[]) => unknown;
}

/**
 * openObsidianSettings opens a tab of Obsidian's settings, or a page within
 * it. Where that is not possible, it gets as close as it can: the tab, else
 * the settings as they open by default. It returns whether they opened at all.
 */
export const openObsidianSettings = (
  app: App,
  tab: string,
  page?: string,
): boolean => {
  const setting = (app as unknown as { setting?: SettingsWindow }).setting;
  if (!setting) {
    return false;
  }
  // Whether the function is there and found what to open.
  const attempt = (open: () => unknown): boolean => {
    try {
      return !!open();
    } catch (e) {
      console.warn('ledger: could not open this part of the settings', e);
      return false;
    }
  };
  if (page && attempt(() => setting.openPagePath?.(tab, [page]))) {
    return true;
  }
  const opened = attempt(() => {
    setting.open?.();
    return setting.open !== undefined;
  });
  attempt(() => setting.openTabById?.(tab));
  return opened;
};
