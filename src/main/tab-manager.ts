import crypto from 'node:crypto';
import path from 'node:path';
import { app, session, WebContentsView } from 'electron';
import type { Session } from 'electron';
import { TABLO_URL } from '../shared/constants.ts';
import type { DownloadItemState, ITabController } from '../shared/host-contracts.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { Disposable } from '../shared/module-contract.ts';
import type { TabState } from '../shared/types.ts';
import type { SettingsStore } from './storage.ts';
import { isAllowedWebUrl, isTabloUrl, resolveAddressInput } from './url-resolver.ts';
import type { WindowManager } from './window-manager.ts';

interface InternalTab {
  state: TabState;
  view: WebContentsView | null;
  cssKeys: Map<string, string>;
}

export class TabManager implements ITabController {
  private readonly windowManager: WindowManager;
  private readonly settingsStore: SettingsStore;
  private readonly tabPreloadPath: string;
  private readonly tabs: InternalTab[] = [];
  private activeTabId: string | null = null;
  private readonly tabLoadedListeners: Set<(tabId: string, url: string) => void> = new Set();
  private downloadListenerAttached = false;
  private activeTabBackgroundThrottling = true;

  constructor(
    windowManager: WindowManager,
    settingsStore: SettingsStore,
    tabPreloadPath: string,
  ) {
    this.windowManager = windowManager;
    this.settingsStore = settingsStore;
    this.tabPreloadPath = tabPreloadPath;

    this.windowManager.bindLayoutProvider(() => {
      const active = this.getActiveInternalTab();
      return {
        activeView: active?.view ?? null,
        isTablo: !active || isTabloUrl(active.state.url),
      };
    });

    this.attachDownloadHandler();
  }

  getSession(): Session {
    return session.defaultSession;
  }

  getActiveTab(): TabState | null {
    const active = this.getActiveInternalTab();
    return active ? { ...active.state } : null;
  }

  getAllTabs(): TabState[] {
    return this.tabs.map((tab) => ({ ...tab.state }));
  }

  createTab(url: string = TABLO_URL, activate = true): TabState {
    const searchEngine = this.settingsStore.getSettings().searchEngine;
    const resolved = resolveAddressInput(url, searchEngine);
    const id = crypto.randomUUID();
    const isTablo = isTabloUrl(resolved);

    const internal: InternalTab = {
      state: {
        id,
        title: isTablo ? 'Табло' : resolved,
        url: resolved,
        pinned: false,
        active: false,
        loading: !isTablo,
        canGoBack: false,
        canGoForward: false,
        muted: false,
        suspended: false,
      },
      view: null,
      cssKeys: new Map(),
    };

    this.tabs.push(internal);

    if (!isTablo) {
      this.ensureViewForTab(internal);
      void internal.view?.webContents.loadURL(resolved).catch(() => {
        internal.state.loading = false;
        this.emitTabsChanged();
      });
    }

    if (activate || !this.activeTabId) {
      this.setActiveInternal(id);
    } else {
      this.emitTabsChanged();
    }

    return { ...internal.state };
  }

  closeTab(id: string): void {
    const index = this.tabs.findIndex((t) => t.state.id === id);
    if (index < 0) {
      return;
    }

    const [removed] = this.tabs.splice(index, 1);
    const wasActive = removed.state.id === this.activeTabId;
    this.destroyTabView(removed);

    if (this.tabs.length === 0) {
      this.activeTabId = null;
      this.createTab(TABLO_URL, true);
      return;
    }

    if (wasActive) {
      const nextIndex = Math.min(index, this.tabs.length - 1);
      this.setActiveInternal(this.tabs[nextIndex].state.id);
    } else {
      this.emitTabsChanged();
    }
  }

  activateTab(id: string): void {
    const target = this.tabs.find((t) => t.state.id === id);
    if (!target) {
      return;
    }
    this.setActiveInternal(id);
  }

  cycleActiveTab(direction: 1 | -1): void {
    if (this.tabs.length <= 1) {
      return;
    }
    const currentIndex = this.tabs.findIndex((t) => t.state.id === this.activeTabId);
    const base = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (base + direction + this.tabs.length) % this.tabs.length;
    this.setActiveInternal(this.tabs[nextIndex].state.id);
  }

  togglePinTab(id: string): void {
    const target = this.tabs.find((t) => t.state.id === id);
    if (!target) {
      return;
    }
    target.state.pinned = !target.state.pinned;
    this.sortPinnedFirst();
    this.emitTabsChanged();
  }

  reorderTabs(fromId: string, toId: string): void {
    if (fromId === toId) {
      return;
    }
    const fromIndex = this.tabs.findIndex((t) => t.state.id === fromId);
    const toIndex = this.tabs.findIndex((t) => t.state.id === toId);
    if (fromIndex < 0 || toIndex < 0) {
      return;
    }
    const [moved] = this.tabs.splice(fromIndex, 1);
    this.tabs.splice(toIndex, 0, moved);
    this.sortPinnedFirst();
    this.emitTabsChanged();
  }

  navigateActive(input: string): void {
    let active = this.getActiveInternalTab();
    if (!active) {
      this.createTab(input, true);
      return;
    }

    const searchEngine = this.settingsStore.getSettings().searchEngine;
    const targetUrl = resolveAddressInput(input, searchEngine);

    if (isTabloUrl(targetUrl)) {
      this.destroyTabView(active);
      active.state.url = TABLO_URL;
      active.state.title = 'Табло';
      active.state.favicon = undefined;
      active.state.loading = false;
      active.state.canGoBack = false;
      active.state.canGoForward = false;
      active.state.suspended = false;
      this.windowManager.relayout();
      this.emitTabsChanged();
      return;
    }

    active.state.url = targetUrl;
    active.state.suspended = false;
    active.state.loading = true;
    const view = this.ensureViewForTab(active);
    this.windowManager.relayout();
    this.emitTabsChanged();

    void view.webContents.loadURL(targetUrl).catch(() => {
      const stillExists = this.tabs.find((t) => t.state.id === active?.state.id) ?? null;
      if (stillExists) {
        stillExists.state.loading = false;
        this.emitTabsChanged();
      }
    });
  }

  goBack(): void {
    const active = this.getActiveInternalTab();
    if (active?.view && active.view.webContents.navigationHistory.canGoBack()) {
      active.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(): void {
    const active = this.getActiveInternalTab();
    if (active?.view && active.view.webContents.navigationHistory.canGoForward()) {
      active.view.webContents.navigationHistory.goForward();
    }
  }

  reload(): void {
    const active = this.getActiveInternalTab();
    if (active?.view && !active.view.webContents.isDestroyed()) {
      active.view.webContents.reload();
    }
  }

  stop(): void {
    const active = this.getActiveInternalTab();
    if (active?.view && !active.view.webContents.isDestroyed()) {
      active.view.webContents.stop();
      active.state.loading = false;
      this.emitTabsChanged();
    }
  }

  async executeInActiveTab<T = unknown>(js: string): Promise<T> {
    const active = this.getActiveInternalTab();
    if (!active?.view || active.view.webContents.isDestroyed() || isTabloUrl(active.state.url)) {
      throw new Error('No active web page tab available for script execution');
    }
    return (await active.view.webContents.executeJavaScript(js, true)) as T;
  }

  async insertCssInActiveTab(key: string, css: string): Promise<void> {
    const active = this.getActiveInternalTab();
    if (!active?.view || active.view.webContents.isDestroyed() || isTabloUrl(active.state.url)) {
      return;
    }

    const previousKey = active.cssKeys.get(key);
    if (previousKey) {
      try {
        await active.view.webContents.removeInsertedCSS(previousKey);
      } catch {
        // Ignore stale CSS keys after navigation.
      }
      active.cssKeys.delete(key);
    }

    try {
      const insertedKey = await active.view.webContents.insertCSS(css);
      active.cssKeys.set(key, insertedKey);
    } catch {
      // Ignore if tab navigated away mid-call.
    }
  }

  async removeCssFromActiveTab(key: string): Promise<void> {
    for (const tab of this.tabs) {
      const cssKey = tab.cssKeys.get(key);
      if (!cssKey) {
        continue;
      }
      tab.cssKeys.delete(key);
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        try {
          await tab.view.webContents.removeInsertedCSS(cssKey);
        } catch {
          // Ignore stale CSS keys.
        }
      }
    }
  }

  broadcastToTabs(channel: string, payload?: unknown): void {
    for (const tab of this.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.send('oasis:tab-command', { channel, payload });
      }
    }
  }

  onTabLoaded(cb: (tabId: string, url: string) => void): Disposable {
    this.tabLoadedListeners.add(cb);
    return {
      dispose: (): void => {
        this.tabLoadedListeners.delete(cb);
      },
    };
  }

  suspendBackgroundTabs(): number {
    let count = 0;
    for (const tab of this.tabs) {
      if (
        tab.state.id === this.activeTabId ||
        tab.state.pinned ||
        isTabloUrl(tab.state.url) ||
        !tab.view
      ) {
        continue;
      }
      this.destroyTabView(tab);
      tab.state.suspended = true;
      tab.state.loading = false;
      count += 1;
    }
    if (count > 0) {
      this.emitTabsChanged();
    }
    return count;
  }

  resumeSuspendedTabs(): number {
    let count = 0;
    for (const tab of this.tabs) {
      if (!tab.state.suspended) {
        continue;
      }
      tab.state.suspended = false;
      if (!isTabloUrl(tab.state.url)) {
        const view = this.ensureViewForTab(tab);
        tab.state.loading = true;
        void view.webContents.loadURL(tab.state.url).catch(() => {
          tab.state.loading = false;
          this.emitTabsChanged();
        });
      }
      count += 1;
    }
    if (count > 0) {
      this.windowManager.relayout();
      this.emitTabsChanged();
    }
    return count;
  }

  setActiveTabBackgroundThrottling(throttled: boolean): void {
    this.activeTabBackgroundThrottling = throttled;
    const active = this.getActiveInternalTab();
    if (active?.view && !active.view.webContents.isDestroyed()) {
      active.view.webContents.setBackgroundThrottling(throttled);
    }
  }

  disposeAll(): void {
    for (const tab of this.tabs) {
      this.destroyTabView(tab);
    }
    this.tabs.length = 0;
    this.tabLoadedListeners.clear();
  }

  private getActiveInternalTab(): InternalTab | null {
    if (!this.activeTabId) {
      return null;
    }
    return this.tabs.find((t) => t.state.id === this.activeTabId) ?? null;
  }

  private setActiveInternal(id: string): void {
    this.activeTabId = id;
    for (const tab of this.tabs) {
      tab.state.active = tab.state.id === id;
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.setBackgroundThrottling(
          tab.state.active ? this.activeTabBackgroundThrottling : true,
        );
      }
    }

    const active = this.getActiveInternalTab();
    if (active && active.state.suspended && !isTabloUrl(active.state.url)) {
      active.state.suspended = false;
      active.state.loading = true;
      const view = this.ensureViewForTab(active);
      void view.webContents.loadURL(active.state.url).catch(() => {
        active.state.loading = false;
        this.emitTabsChanged();
      });
    }

    this.windowManager.relayout();
    this.emitTabsChanged();
  }

  private sortPinnedFirst(): void {
    const pinned = this.tabs.filter((t) => t.state.pinned);
    const unpinned = this.tabs.filter((t) => !t.state.pinned);
    this.tabs.splice(0, this.tabs.length, ...pinned, ...unpinned);
  }

  private ensureViewForTab(tab: InternalTab): WebContentsView {
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      this.windowManager.ensureTabViewInWindow(tab.view);
      return tab.view;
    }

    const view = new WebContentsView({
      webPreferences: {
        preload: this.tabPreloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: true,
      },
    });

    tab.view = view;
    tab.cssKeys.clear();
    const wc = view.webContents;

    wc.setBackgroundThrottling(tab.state.active ? this.activeTabBackgroundThrottling : true);
    this.windowManager.attachShortcutListener(wc);
    this.windowManager.ensureTabViewInWindow(view);

    wc.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        this.createTab(url, true);
      }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, targetUrl) => {
      if (isTabloUrl(targetUrl)) {
        event.preventDefault();
        if (tab.state.id === this.activeTabId) {
          this.navigateActive(TABLO_URL);
        }
        return;
      }
      if (!isAllowedWebUrl(targetUrl)) {
        event.preventDefault();
      }
    });

    const syncNavigationMeta = (): void => {
      if (wc.isDestroyed()) {
        return;
      }
      const currentUrl = wc.getURL();
      if (currentUrl) {
        tab.state.url = currentUrl;
      }
      const title = wc.getTitle();
      if (title) {
        tab.state.title = title;
      }
      tab.state.canGoBack = wc.navigationHistory.canGoBack();
      tab.state.canGoForward = wc.navigationHistory.canGoForward();
      this.emitTabsChanged();
    };

    wc.on('did-start-loading', () => {
      tab.state.loading = true;
      this.emitTabsChanged();
    });

    wc.on('did-stop-loading', () => {
      tab.state.loading = false;
      syncNavigationMeta();
    });

    wc.on('did-finish-load', () => {
      tab.state.loading = false;
      tab.cssKeys.clear();
      syncNavigationMeta();
      const currentUrl = wc.getURL();
      if (currentUrl && (currentUrl.startsWith('http://') || currentUrl.startsWith('https://'))) {
        const updatedHistory = this.settingsStore.addHistory({
          url: currentUrl,
          title: wc.getTitle() || currentUrl,
        });
        this.windowManager.notifyUi(OASIS_IPC.nav.historyChanged, updatedHistory);
      }
      for (const listener of this.tabLoadedListeners) {
        try {
          listener(tab.state.id, currentUrl);
        } catch {
          // Isolate listener errors.
        }
      }
    });

    wc.on('did-fail-load', (_event, errorCode) => {
      if (errorCode === -3) {
        // ERR_ABORTED is expected on quick redirects/stops.
        return;
      }
      tab.state.loading = false;
      syncNavigationMeta();
    });

    wc.on('did-navigate', syncNavigationMeta);
    wc.on('did-navigate-in-page', syncNavigationMeta);

    wc.on('page-title-updated', (_event, title) => {
      tab.state.title = title || tab.state.url;
      this.emitTabsChanged();
    });

    wc.on('page-favicon-updated', (_event, favicons) => {
      if (favicons.length > 0) {
        tab.state.favicon = favicons[0];
        this.emitTabsChanged();
      }
    });

    wc.on('media-started-playing', () => {
      tab.state.muted = wc.isAudioMuted();
      this.emitTabsChanged();
    });

    return view;
  }

  private destroyTabView(tab: InternalTab): void {
    const view = tab.view;
    tab.view = null;
    tab.cssKeys.clear();
    if (!view) {
      return;
    }
    this.windowManager.removeTabViewFromWindow(view);
    if (!view.webContents.isDestroyed()) {
      view.webContents.close();
    }
  }

  private attachDownloadHandler(): void {
    if (this.downloadListenerAttached) {
      return;
    }
    this.downloadListenerAttached = true;

    const downloadsDir = app.getPath('downloads');
    this.getSession().on('will-download', (_event, item) => {
      const id = crypto.randomUUID();
      const filename = item.getFilename() || `download-${Date.now()}`;
      const savePath = path.join(downloadsDir, filename);
      const startedAt = Date.now();
      item.setSavePath(savePath);

      const emit = (status: DownloadItemState['status']): void => {
        const record: DownloadItemState = {
          id,
          filename,
          url: item.getURL(),
          savePath: item.getSavePath() || savePath,
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          status,
          startedAt,
          updatedAt: Date.now(),
        };
        const list = this.settingsStore.upsertDownload(record);
        this.windowManager.notifyUi(OASIS_IPC.nav.downloadsChanged, list);
      };

      emit('progressing');

      item.on('updated', (_e, state) => {
        emit(state === 'interrupted' ? 'interrupted' : 'progressing');
      });

      item.once('done', (_e, state) => {
        if (state === 'completed') {
          emit('completed');
        } else if (state === 'cancelled') {
          emit('cancelled');
        } else {
          emit('interrupted');
        }
      });
    });
  }

  private emitTabsChanged(): void {
    this.windowManager.notifyUi(OASIS_IPC.tabs.changed, this.getAllTabs());
  }
}
