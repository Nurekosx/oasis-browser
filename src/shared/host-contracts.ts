import type { Disposable } from './module-contract.ts';
import type { TabState } from './types.ts';

export type SidebarPanelId = 'ai' | 'translator' | 'network-ru' | 'vault' | 'game-mode';

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export type DownloadStatus = 'progressing' | 'completed' | 'cancelled' | 'interrupted';

export interface DownloadItemState {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  status: DownloadStatus;
  startedAt: number;
  updatedAt: number;
}

export interface ResourceStats {
  rssMb: number;
  heapMb: number;
  totalTabs: number;
  activeViews: number;
  suspendedTabs: number;
  closedCount: number;
}

export interface UiWindowState {
  topChromeHidden: boolean;
  fullscreen: boolean;
  sidebarOpen: boolean;
  quickRailOpen: boolean;
  activePanel: SidebarPanelId;
  uiOverlayOpen: boolean;
  closeTabShortcutLocked: boolean;
  focusModeActive: boolean;
  focusDimLevel: number;
}

export interface ITabController {
  getActiveTab(): TabState | null;
  getAllTabs(): TabState[];
  createTab(url?: string, activate?: boolean): TabState;
  closeTab(id: string): void;
  activateTab(id: string): void;
  togglePinTab(id: string): void;
  navigateActive(input: string): void;
  goBack(): void;
  goForward(): void;
  reload(): void;
  stop(): void;
  executeInActiveTab<T = unknown>(js: string): Promise<T>;
  insertCssInActiveTab(key: string, css: string): Promise<void>;
  removeCssFromActiveTab(key: string): Promise<void>;
  broadcastToTabs(channel: string, payload?: unknown): void;
  onTabLoaded(cb: (tabId: string, url: string) => void): Disposable;
  suspendBackgroundTabs(): number;
  resumeSuspendedTabs(): number;
  setActiveTabBackgroundThrottling(throttled: boolean): void;
  getSession(): unknown;
}

export interface IWindowController {
  setTopChromeHidden(hidden: boolean): void;
  setFullscreen(fullscreen: boolean): void;
  setSidebarState(open: boolean, activePanel?: string): void;
  setUiOverlayOpen(open: boolean): void;
  setCloseTabShortcutLocked(locked: boolean): void;
  onWindowMinimizeOrBlur(cb: () => void): Disposable;
}
