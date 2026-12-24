import crypto from 'node:crypto';
import path from 'node:path';
import { app, session, WebContentsView } from 'electron';
import type { Session } from 'electron';
import { TABLO_URL } from '../shared/constants.ts';
import type { DownloadItemState, ITabController, ResourceStats } from '../shared/host-contracts.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { Disposable } from '../shared/module-contract.ts';
import type { TabState } from '../shared/types.ts';
import type { SettingsStore } from './storage.ts';
import { findDuplicateTabIds } from './tab-utils.ts';
import { isAllowedWebUrl, isTabloUrl, resolveAddressInput } from './url-resolver.ts';
import type { WindowManager } from './window-manager.ts';

export { findDuplicateTabIds } from './tab-utils.ts';

const MAX_CLOSED_TAB_URLS = 25;
const MAX_OPEN_MANY_BATCH = 30;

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
  private readonly closedTabUrls: string[] = [];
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
    return this.insertTab(url, activate);
  }

  createTabAfter(afterId: string, url: string = TABLO_URL, activate = true): TabState {
    const idx = this.tabs.findIndex((t) => t.state.id === afterId);
    if (idx < 0) {
      return this.insertTab(url, activate);
    }
    return this.insertTab(url, activate, idx + 1);
  }

  duplicateTab(id: string): TabState | null {
    const target = this.tabs.find((t) => t.state.id === id);
    if (!target) {
      return null;
    }
    return this.createTabAfter(id, target.state.url, true);
  }

  openManyTabs(urls: string[]): TabState[] {
    const cleaned = urls
      .filter((u): u is string => typeof u === 'string')
      .map((u) => u.trim())
      .filter((u) => u.length > 0)
      .slice(0, MAX_OPEN_MANY_BATCH);
    const created: TabState[] = [];
    for (let i = 0; i < cleaned.length; i += 1) {
      created.push(this.insertTab(cleaned[i], i === 0));
    }
    return created;
  }

  getClosedTabCount(): number {
    return this.closedTabUrls.length;
  }

  reopenClosedTab(): TabState | null {
    const url = this.closedTabUrls.pop();
    if (!url) {
      return null;
    }
    return this.createTab(url, true);
  }

  toggleMuteTab(id: string): TabState | null {
    const target = this.tabs.find((t) => t.state.id === id);
    if (!target) {
      return null;
    }
    const nextMuted = !Boolean(target.state.muted);
    target.state.muted = nextMuted;
    if (target.view && !target.view.webContents.isDestroyed()) {
      target.view.webContents.setAudioMuted(nextMuted);
    }
    this.emitTabsChanged();
    return { ...target.state };
  }

  suspendTab(id: string): boolean {
    const target = this.tabs.find((t) => t.state.id === id);
    if (!target || target.state.id === this.activeTabId || isTabloUrl(target.state.url) || !target.view) {
      return false;
    }
    this.destroyTabView(target);
    target.state.suspended = true;
    target.state.loading = false;
    target.state.audible = false;
    this.emitTabsChanged();
    return true;
  }

  closeOtherTabs(keepId: string): number {
    const keepExists = this.tabs.some((t) => t.state.id === keepId);
    if (!keepExists) {
      return 0;
    }
    let closed = 0;
    let activeRemoved = false;
    for (let i = this.tabs.length - 1; i >= 0; i -= 1) {
      const tab = this.tabs[i];
      if (tab.state.id === keepId || tab.state.pinned) {
        continue;
      }
      if (tab.state.id === this.activeTabId) {
        activeRemoved = true;
      }
      this.recordClosedUrl(tab.state.url);
      this.destroyTabView(tab);
      this.tabs.splice(i, 1);
      closed += 1;
    }
    if (closed > 0) {
      if (activeRemoved) {
        this.setActiveInternal(keepId);
      } else {
        this.emitTabsChanged();
      }
    }
    return closed;
  }

  closeTabsToRight(fromId: string): number {
    const fromIndex = this.tabs.findIndex((t) => t.state.id === fromId);
    if (fromIndex < 0) {
      return 0;
    }
    let closed = 0;
    let activeRemoved = false;
    for (let i = this.tabs.length - 1; i > fromIndex; i -= 1) {
      const tab = this.tabs[i];
      if (tab.state.pinned) {
        continue;
      }
      if (tab.state.id === this.activeTabId) {
        activeRemoved = true;
      }
      this.recordClosedUrl(tab.state.url);
      this.destroyTabView(tab);
      this.tabs.splice(i, 1);
      closed += 1;
    }
    if (closed > 0) {
      if (activeRemoved) {
        this.setActiveInternal(fromId);
      } else {
        this.emitTabsChanged();
      }
    }
    return closed;
  }

  closeDuplicateTabs(): number {
    const dupIds = new Set(findDuplicateTabIds(this.tabs.map((t) => t.state)));
    if (dupIds.size === 0) {
      return 0;
    }
    let closed = 0;
    for (let i = this.tabs.length - 1; i >= 0; i -= 1) {
      const tab = this.tabs[i];
      if (!dupIds.has(tab.state.id)) {
        continue;
      }
      this.recordClosedUrl(tab.state.url);
      this.destroyTabView(tab);
      this.tabs.splice(i, 1);
      closed += 1;
    }
    if (closed > 0) {
      if (!this.activeTabId || !this.tabs.some((t) => t.state.id === this.activeTabId)) {
        if (this.tabs.length > 0) {
          this.setActiveInternal(this.tabs[0].state.id);
        } else {
          this.createTab(TABLO_URL, true);
        }
      } else {
        this.emitTabsChanged();
      }
    }
    return closed;
  }

  activateTabByIndex(index: number): void {
    if (index < 0 || index >= this.tabs.length) {
      return;
    }
    this.setActiveInternal(this.tabs[index].state.id);
  }

  activateLastTab(): void {
    if (this.tabs.length === 0) {
      return;
    }
    this.setActiveInternal(this.tabs[this.tabs.length - 1].state.id);
  }

  getResourceStats(): ResourceStats {
    const mem = process.memoryUsage();
    let activeViews = 0;
    let suspendedTabs = 0;
    for (const tab of this.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        activeViews += 1;
      }
      if (tab.state.suspended) {
        suspendedTabs += 1;
      }
    }
    return {
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapMb: Math.round(mem.heapUsed / (1024 * 1024)),
      totalTabs: this.tabs.length,
      activeViews,
      suspendedTabs,
      closedCount: this.closedTabUrls.length,
    };
  }

  closeTab(id: string): void {
    const index = this.tabs.findIndex((t) => t.state.id === id);
    if (index < 0) {
      return;
    }

    const [removed] = this.tabs.splice(index, 1);
    const wasActive = removed.state.id === this.activeTabId;
    this.recordClosedUrl(removed.state.url);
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
      active.state.audible = false;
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
      tab.state.audible = false;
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

  private insertTab(url: string, activate: boolean, insertAt?: number): TabState {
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
        audible: false,
        muted: false,
        suspended: false,
      },
      view: null,
      cssKeys: new Map(),
    };

    if (typeof insertAt === 'number' && insertAt >= 0 && insertAt < this.tabs.length) {
      this.tabs.splice(insertAt, 0, internal);
      this.sortPinnedFirst();
    } else {
      this.tabs.push(internal);
    }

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

  private recordClosedUrl(url: string): void {
    const trimmed = url.trim();
    if (!trimmed || isTabloUrl(trimmed)) {
      return;
    }
    this.closedTabUrls.push(trimmed);
    if (this.closedTabUrls.length > MAX_CLOSED_TAB_URLS) {
      this.closedTabUrls.shift();
    }
  }

  private getActiveInternalTab(): InternalTab | null {
    if (!this.activeTabId) {
      return null;
    }
    return this.tabs.find((t) => t.state.id === this.activeTabId) ?? null;
  }

  private setActiveInternal(id: string): void {
    const previousId = this.activeTabId;
    if (previousId && previousId !== id) {
      this.requestVideoPiP(previousId);
    }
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

  private requestVideoPiP(previousTabId: string): void {
    const tab = this.tabs.find((t) => t.state.id === previousTabId);
    if (!tab || !tab.view || tab.view.webContents.isDestroyed() || isTabloUrl(tab.state.url)) {
      return;
    }
    const webContents = tab.view.webContents;
    const js = [
      '(() => {',
      '  const videos = Array.from(document.querySelectorAll("video"));',
      '  const playing = videos.find((video) => {',
      '    return !video.paused && !video.ended && video.readyState >= 2 && video.currentTime > 0;',
      '  });',
      '  if (!playing) { return "none"; }',
      '  if (document.pictureInPictureElement) { return "already"; }',
      '  if (typeof playing.requestPictureInPicture !== "function") { return "unsupported"; }',
      '  playing.requestPictureInPicture().then(() => "pip").catch(() => "rejected");',
      '  return "requested";',
      '})()',
    ].join('\n');
    void webContents.executeJavaScript(js).catch(() => undefined);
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
    if (tab.state.muted) {
      wc.setAudioMuted(true);
    }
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
      tab.state.audible = true;
      tab.state.muted = wc.isAudioMuted();
      this.emitTabsChanged();
    });

    wc.on('media-paused', () => {
      tab.state.audible = false;
      tab.state.muted = wc.isAudioMuted();
      this.emitTabsChanged();
    });

    return view;
  }

  private destroyTabView(tab: InternalTab): void {
    const view = tab.view;
    tab.view = null;
    tab.cssKeys.clear();
    tab.state.audible = false;
    if (!view) {
      return;
    }
    this.windowManager.removeTabViewFromWindow(view);
    if (!view.webContents.isDestroyed()) {
      try {
        view.webContents.close({ waitForBeforeUnload: false });
      } catch {
        try {
          view.webContents.close();
        } catch {
          // Ignore close errors during teardown.
        }
      }
      try {
        (view.webContents as unknown as { destroy?: () => void }).destroy?.();
      } catch {
        // Ignore destroy errors during teardown.
      }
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
