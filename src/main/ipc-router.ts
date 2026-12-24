import { app, dialog, ipcMain, session, shell } from 'electron';
import type { FocusModeModule } from '../modules/focus-mode/index.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { Disposable, OasisModuleId } from '../shared/module-contract.ts';
import type { OasisSettings, TabloTile } from '../shared/types.ts';
import type { BrowserImportService, ImportKinds } from './browser-import.ts';
import type { DefaultBrowserService } from './default-browser.ts';
import type { ModuleManager } from './module-manager.ts';
import type { SettingsStore } from './storage.ts';
import type { TabManager } from './tab-manager.ts';
import type { UpdaterService } from './updater.ts';
import type { WindowManager } from './window-manager.ts';

export class IpcRouter {
  private readonly registeredChannels: Set<string> = new Set();

  registerHandle(channel: string, handler: (...args: any[]) => any): Disposable {
    if (this.registeredChannels.has(channel)) {
      ipcMain.removeHandler(channel);
      this.registeredChannels.delete(channel);
    }

    ipcMain.handle(channel, (_event, ...args: unknown[]) => handler(...args));
    this.registeredChannels.add(channel);

    return {
      dispose: (): void => {
        if (this.registeredChannels.has(channel)) {
          ipcMain.removeHandler(channel);
          this.registeredChannels.delete(channel);
        }
      },
    };
  }

  disposeAll(): void {
    for (const channel of this.registeredChannels) {
      ipcMain.removeHandler(channel);
    }
    this.registeredChannels.clear();
  }
}

export interface CoreIpcDeps {
  router: IpcRouter;
  windowManager: WindowManager;
  tabManager: TabManager;
  settingsStore: SettingsStore;
  moduleManager: ModuleManager;
  focusMode: FocusModeModule;
  updater: UpdaterService;
  browserImport: BrowserImportService;
  defaultBrowser: DefaultBrowserService;
}

export function registerCoreIpcHandlers(deps: CoreIpcDeps): void {
  const {
    router,
    windowManager,
    tabManager,
    settingsStore,
    moduleManager,
    focusMode,
    updater,
    browserImport,
    defaultBrowser,
  } = deps;

  // Tabs
  router.registerHandle(OASIS_IPC.tabs.list, () => tabManager.getAllTabs());
  router.registerHandle(OASIS_IPC.tabs.create, (url?: string, activate?: boolean) =>
    tabManager.createTab(typeof url === 'string' ? url : undefined, activate !== false),
  );
  router.registerHandle(
    OASIS_IPC.tabs.createAfter,
    (afterId: string, url?: string, activate?: boolean) =>
      tabManager.createTabAfter(
        typeof afterId === 'string' ? afterId : '',
        typeof url === 'string' ? url : undefined,
        activate !== false,
      ),
  );
  router.registerHandle(OASIS_IPC.tabs.duplicate, (id: string) =>
    typeof id === 'string' ? tabManager.duplicateTab(id) : null,
  );
  router.registerHandle(OASIS_IPC.tabs.reopenClosed, () => tabManager.reopenClosedTab());
  router.registerHandle(OASIS_IPC.tabs.close, (id: string) => {
    if (typeof id === 'string') {
      tabManager.closeTab(id);
    }
  });
  router.registerHandle(OASIS_IPC.tabs.closeOthers, (keepId: string) =>
    typeof keepId === 'string' ? tabManager.closeOtherTabs(keepId) : 0,
  );
  router.registerHandle(OASIS_IPC.tabs.closeRight, (fromId: string) =>
    typeof fromId === 'string' ? tabManager.closeTabsToRight(fromId) : 0,
  );
  router.registerHandle(OASIS_IPC.tabs.closeDuplicates, () => tabManager.closeDuplicateTabs());
  router.registerHandle(OASIS_IPC.tabs.openMany, (urls: string[]) =>
    Array.isArray(urls) ? tabManager.openManyTabs(urls) : [],
  );
  router.registerHandle(OASIS_IPC.tabs.activate, (id: string) => {
    if (typeof id === 'string') {
      tabManager.activateTab(id);
    }
  });
  router.registerHandle(OASIS_IPC.tabs.pin, (id: string) => {
    if (typeof id === 'string') {
      tabManager.togglePinTab(id);
    }
  });
  router.registerHandle(OASIS_IPC.tabs.mute, (id: string) =>
    typeof id === 'string' ? tabManager.toggleMuteTab(id) : null,
  );
  router.registerHandle(OASIS_IPC.tabs.suspendOne, (id: string) =>
    typeof id === 'string' ? tabManager.suspendTab(id) : false,
  );
  router.registerHandle(OASIS_IPC.tabs.reorder, (fromId: string, toId: string) => {
    if (typeof fromId === 'string' && typeof toId === 'string') {
      tabManager.reorderTabs(fromId, toId);
    }
  });

  // Navigation, Bookmarks, History, Downloads
  router.registerHandle(OASIS_IPC.nav.go, (input: string) => {
    if (typeof input === 'string') {
      tabManager.navigateActive(input);
    }
  });
  router.registerHandle(OASIS_IPC.nav.back, () => tabManager.goBack());
  router.registerHandle(OASIS_IPC.nav.forward, () => tabManager.goForward());
  router.registerHandle(OASIS_IPC.nav.reload, () => tabManager.reload());
  router.registerHandle(OASIS_IPC.nav.stop, () => tabManager.stop());

  router.registerHandle(OASIS_IPC.nav.openBookmarks, () => {
    windowManager.notifyUi(OASIS_IPC.nav.openBookmarks, null);
  });
  router.registerHandle(OASIS_IPC.nav.openHistory, () => {
    windowManager.notifyUi(OASIS_IPC.nav.openHistory, null);
  });
  router.registerHandle(OASIS_IPC.nav.openDownloads, () => {
    windowManager.notifyUi(OASIS_IPC.nav.openDownloads, null);
  });

  router.registerHandle(
    OASIS_IPC.nav.bookmarkToggle,
    (input: { url: string; title: string; favicon?: string }) => {
      if (!input || typeof input.url !== 'string') {
        return { added: false, bookmarks: settingsStore.getBookmarks() };
      }
      const result = settingsStore.toggleBookmark(input);
      windowManager.notifyUi(OASIS_IPC.nav.bookmarksChanged, result.bookmarks);
      return result;
    },
  );
  router.registerHandle(OASIS_IPC.nav.getBookmarks, () => settingsStore.getBookmarks());
  router.registerHandle(OASIS_IPC.nav.getHistory, () => settingsStore.getHistory());
  router.registerHandle(OASIS_IPC.nav.clearHistory, () => {
    const empty = settingsStore.clearHistory();
    windowManager.notifyUi(OASIS_IPC.nav.historyChanged, empty);
    return empty;
  });
  router.registerHandle(OASIS_IPC.nav.getDownloads, () => settingsStore.getDownloads());
  router.registerHandle(OASIS_IPC.nav.openDownloadFolder, async (filePath?: string) => {
    if (typeof filePath === 'string' && filePath.trim().length > 0) {
      shell.showItemInFolder(filePath);
      return true;
    }
    await shell.openPath(app.getPath('downloads'));
    return true;
  });

  // Modules
  router.registerHandle(OASIS_IPC.modules.list, () => moduleManager.getAllStatuses());
  router.registerHandle(OASIS_IPC.modules.getStatus, (id?: OasisModuleId) => {
    const statuses = moduleManager.getAllStatuses();
    return id ? statuses.find((s) => s.id === id) ?? null : statuses;
  });
  router.registerHandle(OASIS_IPC.modules.setEnabled, async (id: OasisModuleId, enabled: boolean) => {
    return moduleManager.setModuleEnabled(id, Boolean(enabled));
  });

  // Settings
  router.registerHandle(OASIS_IPC.settings.getAll, () => settingsStore.getSettings());
  router.registerHandle(OASIS_IPC.settings.get, (key: string, fallback: unknown) =>
    settingsStore.getSetting(key, fallback),
  );
  router.registerHandle(OASIS_IPC.settings.set, (key: string, value: unknown) => {
    settingsStore.setSetting(key, value);
    const updated = settingsStore.getSettings();
    if (key === 'showQuickRail') {
      windowManager.setQuickRailOpen(updated.showQuickRail);
    }
    windowManager.notifyUi(OASIS_IPC.settings.changed, updated);
    return updated;
  });
  router.registerHandle(OASIS_IPC.settings.update, (patch: Partial<OasisSettings>) => {
    const updated = settingsStore.updateSettings(patch ?? {});
    if (typeof patch?.focusDimLevel === 'number') {
      windowManager.setFocusDimLevelState(updated.focusDimLevel);
      void focusMode.applyDimLevel(updated.focusDimLevel);
    }
    if (typeof patch?.showQuickRail === 'boolean') {
      windowManager.setQuickRailOpen(updated.showQuickRail);
    }
    windowManager.notifyUi(OASIS_IPC.settings.changed, updated);
    return updated;
  });
  router.registerHandle(OASIS_IPC.settings.tabloTilesUpdate, (tiles: TabloTile[]) => {
    const updated = settingsStore.updateTabloTiles(Array.isArray(tiles) ? tiles : []);
    windowManager.notifyUi(OASIS_IPC.settings.changed, updated);
    return updated;
  });

  // UI Window state
  router.registerHandle(OASIS_IPC.ui.getUiState, () => windowManager.getUiState());
  router.registerHandle(OASIS_IPC.ui.sidebarToggle, (open: boolean, activePanel?: string) => {
    windowManager.setSidebarState(Boolean(open), activePanel);
    return windowManager.getUiState();
  });
  router.registerHandle(OASIS_IPC.ui.overlayState, (open: boolean) => {
    windowManager.setUiOverlayOpen(Boolean(open));
    return windowManager.getUiState();
  });
  router.registerHandle(OASIS_IPC.ui.toggleFullscreen, (flag?: boolean) => {
    const next = typeof flag === 'boolean' ? flag : !windowManager.getUiState().fullscreen;
    windowManager.setFullscreen(next);
    return windowManager.getUiState();
  });
  router.registerHandle(OASIS_IPC.ui.focusToggle, async (enabled?: boolean) => {
    const current = windowManager.getUiState().focusModeActive;
    const next = typeof enabled === 'boolean' ? enabled : !current;
    await moduleManager.setModuleEnabled('focus-mode', next);
    return windowManager.getUiState();
  });
  router.registerHandle(OASIS_IPC.ui.focusSetDim, async (level: number) => {
    const numeric = typeof level === 'number' && Number.isFinite(level) ? level : 0;
    const clamped = Math.max(0, Math.min(0.6, numeric));
    await focusMode.applyDimLevel(clamped);
    windowManager.setFocusDimLevelState(clamped);
    const updated = settingsStore.getSettings();
    windowManager.notifyUi(OASIS_IPC.settings.changed, updated);
    return updated;
  });
  router.registerHandle(OASIS_IPC.ui.openExternal, async (url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
      return true;
    }
    return false;
  });
  router.registerHandle(OASIS_IPC.ui.clearCache, async () => {
    await session.defaultSession.clearCache();
    return true;
  });
  router.registerHandle(OASIS_IPC.ui.getResourceStats, () => tabManager.getResourceStats());
  router.registerHandle(OASIS_IPC.ui.setQuickRail, (open: boolean) => {
    const next = Boolean(open);
    windowManager.setQuickRailOpen(next);
    const updated = settingsStore.updateSettings({ showQuickRail: next });
    windowManager.notifyUi(OASIS_IPC.settings.changed, updated);
    return windowManager.getUiState();
  });

  // Auto-update
  router.registerHandle(OASIS_IPC.updates.getState, () => updater.getState());
  router.registerHandle(OASIS_IPC.updates.check, () => updater.check());
  router.registerHandle(OASIS_IPC.updates.download, () => updater.download());
  router.registerHandle(OASIS_IPC.updates.install, () => updater.install());

  // Import passwords / bookmarks / history from other browsers
  router.registerHandle(OASIS_IPC.browserImport.scan, () => browserImport.scan());
  router.registerHandle(OASIS_IPC.browserImport.importProfile, (profileId: string, kinds: ImportKinds) => {
    const safeKinds: ImportKinds = kinds && typeof kinds === 'object'
      ? {
          passwords: Boolean(kinds.passwords),
          bookmarks: Boolean(kinds.bookmarks),
          history: Boolean(kinds.history),
        }
      : {};
    return browserImport.importProfile(typeof profileId === 'string' ? profileId : '', safeKinds);
  });
  router.registerHandle(OASIS_IPC.browserImport.importCsv, async () => {
    const result = await dialog.showOpenDialog(windowManager.baseWindow, {
      title: 'Импорт паролей из CSV',
      filters: [{ name: 'CSV', extensions: ['csv'] }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }
    return browserImport.importCsvFile(result.filePaths[0]);
  });

  // Default browser registration
  router.registerHandle(OASIS_IPC.defaultBrowser.getStatus, () => defaultBrowser.getStatus());
  router.registerHandle(OASIS_IPC.defaultBrowser.makeDefault, () => defaultBrowser.makeDefault());
}
