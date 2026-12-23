import { BaseWindow, WebContentsView } from 'electron';
import type { WebContents } from 'electron';
import {
  FOCUS_STRIP_HEIGHT,
  LEFT_RAIL_WIDTH,
  SIDEBAR_WIDTH,
  TOP_CHROME_HEIGHT,
} from '../shared/constants.ts';
import type {
  IWindowController,
  SidebarPanelId,
  UiWindowState,
} from '../shared/host-contracts.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { Disposable } from '../shared/module-contract.ts';

export interface ShortcutHandlers {
  onNewTab: () => void;
  onReopenClosedTab: () => void;
  onDuplicateActiveTab: () => void;
  onActivateTabByIndex: (index: number) => void;
  onActivateLastTab: () => void;
  onCloseTab: () => void;
  onFocusAddress: () => void;
  onCycleTab: (direction: 1 | -1) => void;
  onReload: () => void;
  onToggleFocusMode: () => void;
  onExitFocusOrFullscreen: () => void;
}

const VALID_PANELS = new Set<SidebarPanelId>([
  'ai',
  'translator',
  'network-ru',
  'vault',
  'game-mode',
]);

export class WindowManager implements IWindowController {
  readonly baseWindow: BaseWindow;
  readonly uiView: WebContentsView;

  private state: UiWindowState;
  private shortcuts: ShortcutHandlers | null = null;
  private layoutProvider: (() => { activeView: WebContentsView | null; isTablo: boolean }) | null =
    null;
  private readonly attachedShortcutWebContents: WeakSet<WebContents> = new WeakSet();

  constructor(
    uiPreloadPath: string,
    initialFocusDimLevel = 0,
    initialQuickRailOpen = true,
  ) {
    this.state = {
      topChromeHidden: false,
      fullscreen: false,
      sidebarOpen: false,
      quickRailOpen: initialQuickRailOpen,
      activePanel: 'ai',
      uiOverlayOpen: false,
      closeTabShortcutLocked: false,
      focusModeActive: false,
      focusDimLevel: initialFocusDimLevel,
    };

    this.baseWindow = new BaseWindow({
      width: 1380,
      height: 900,
      minWidth: 840,
      minHeight: 560,
      title: 'Оазис',
      backgroundColor: '#e9efe8',
      autoHideMenuBar: true,
    });

    this.uiView = new WebContentsView({
      webPreferences: {
        preload: uiPreloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });

    this.uiView.setBackgroundColor('#e9efe8');
    this.baseWindow.contentView.addChildView(this.uiView);

    this.attachShortcutListener(this.uiView.webContents);

    this.baseWindow.on('resize', () => {
      this.relayout();
    });

    this.baseWindow.on('enter-full-screen', () => {
      this.state = { ...this.state, fullscreen: true };
      this.relayout();
      this.emitState();
    });

    this.baseWindow.on('leave-full-screen', () => {
      this.state = { ...this.state, fullscreen: false };
      this.relayout();
      this.emitState();
    });
  }

  bindLayoutProvider(
    provider: () => { activeView: WebContentsView | null; isTablo: boolean },
  ): void {
    this.layoutProvider = provider;
    this.relayout();
  }

  bindShortcuts(handlers: ShortcutHandlers): void {
    this.shortcuts = handlers;
  }

  bindCloseHandler(onClose: () => void): void {
    this.baseWindow.on('close', () => {
      onClose();
    });
    this.baseWindow.on('closed', () => {
      onClose();
    });
  }

  dispose(): void {
    if (!this.baseWindow.isDestroyed()) {
      try {
        this.baseWindow.hide();
      } catch {
        // Ignore hide errors during shutdown.
      }
      try {
        for (const child of [...this.baseWindow.contentView.children]) {
          this.baseWindow.contentView.removeChildView(child);
        }
      } catch {
        // Ignore child removal errors during shutdown.
      }
    }

    if (!this.uiView.webContents.isDestroyed()) {
      try {
        this.uiView.webContents.close({ waitForBeforeUnload: false });
      } catch {
        try {
          this.uiView.webContents.close();
        } catch {
          // Ignore close errors during shutdown.
        }
      }
      try {
        (this.uiView.webContents as unknown as { destroy?: () => void }).destroy?.();
      } catch {
        // Ignore destroy errors during shutdown.
      }
    }

    if (!this.baseWindow.isDestroyed()) {
      try {
        this.baseWindow.destroy();
      } catch {
        // Ignore destroy errors during shutdown.
      }
    }
  }

  attachShortcutListener(contents: WebContents): void {
    if (this.attachedShortcutWebContents.has(contents)) {
      return;
    }
    this.attachedShortcutWebContents.add(contents);

    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !this.shortcuts) {
        return;
      }

      const key = input.key.toLowerCase();
      const code = input.code;
      const ctrl = input.control || input.meta;
      const shift = input.shift;
      const alt = input.alt;

      if (ctrl && !shift && !alt && (key === 't' || code === 'KeyT')) {
        event.preventDefault();
        this.shortcuts.onNewTab();
        return;
      }

      if (ctrl && shift && !alt && (key === 't' || code === 'KeyT')) {
        event.preventDefault();
        this.shortcuts.onReopenClosedTab();
        return;
      }

      if (ctrl && shift && !alt && (key === 'k' || code === 'KeyK')) {
        event.preventDefault();
        this.shortcuts.onDuplicateActiveTab();
        return;
      }

      if (ctrl && !shift && !alt && (key === 'w' || code === 'KeyW')) {
        if (!this.state.closeTabShortcutLocked) {
          event.preventDefault();
          this.shortcuts.onCloseTab();
        } else {
          event.preventDefault();
        }
        return;
      }

      if (ctrl && !shift && !alt && (key === 'l' || code === 'KeyL')) {
        event.preventDefault();
        this.uiView.webContents.focus();
        this.shortcuts.onFocusAddress();
        return;
      }

      if (ctrl && !shift && !alt) {
        const digitMatch = /^Digit([1-9])$/.exec(code);
        const digitNum = digitMatch
          ? Number(digitMatch[1])
          : key >= '1' && key <= '9'
            ? Number(key)
            : 0;
        if (digitNum >= 1 && digitNum <= 8) {
          event.preventDefault();
          this.shortcuts.onActivateTabByIndex(digitNum - 1);
          return;
        }
        if (digitNum === 9) {
          event.preventDefault();
          this.shortcuts.onActivateLastTab();
          return;
        }
      }

      if (ctrl && !alt && (key === 'tab' || code === 'Tab')) {
        event.preventDefault();
        this.shortcuts.onCycleTab(shift ? -1 : 1);
        return;
      }

      if (key === 'f5' || (ctrl && !shift && !alt && (key === 'r' || code === 'KeyR'))) {
        event.preventDefault();
        this.shortcuts.onReload();
        return;
      }

      if (key === 'f11') {
        event.preventDefault();
        this.setFullscreen(!this.state.fullscreen);
        return;
      }

      if (ctrl && shift && !alt && (key === 'f' || code === 'KeyF')) {
        event.preventDefault();
        this.shortcuts.onToggleFocusMode();
        return;
      }

      if (key === 'escape' && (this.state.fullscreen || this.state.focusModeActive)) {
        event.preventDefault();
        this.shortcuts.onExitFocusOrFullscreen();
      }
    });
  }

  async loadUi(devUrl?: string, htmlFilePath?: string): Promise<void> {
    if (devUrl) {
      await this.uiView.webContents.loadURL(devUrl);
      return;
    }
    if (htmlFilePath) {
      await this.uiView.webContents.loadFile(htmlFilePath);
      return;
    }
    throw new Error('No renderer URL or HTML file path provided to WindowManager.loadUi');
  }

  getUiState(): UiWindowState {
    return { ...this.state };
  }

  notifyUi(event: string, payload: unknown): void {
    if (this.uiView.webContents.isDestroyed()) {
      return;
    }
    this.uiView.webContents.send(event, payload);
  }

  setFocusModeVisual(active: boolean, dimLevel?: number): void {
    this.state = {
      ...this.state,
      focusModeActive: active,
      ...(typeof dimLevel === 'number' ? { focusDimLevel: dimLevel } : {}),
    };
    this.relayout();
    this.emitState();
  }

  setFocusDimLevelState(dimLevel: number): void {
    this.state = {
      ...this.state,
      focusDimLevel: Math.max(0, Math.min(0.6, dimLevel)),
    };
    this.emitState();
  }

  setTopChromeHidden(hidden: boolean): void {
    if (this.state.topChromeHidden === hidden) {
      return;
    }
    this.state = { ...this.state, topChromeHidden: hidden };
    this.relayout();
    this.emitState();
  }

  setFullscreen(fullscreen: boolean): void {
    this.state = { ...this.state, fullscreen };
    if (!this.baseWindow.isDestroyed()) {
      this.baseWindow.setFullScreen(fullscreen);
    }
    this.relayout();
    this.emitState();
  }

  setQuickRailOpen(open: boolean): void {
    if (this.state.quickRailOpen === open) {
      return;
    }
    this.state = { ...this.state, quickRailOpen: open };
    this.relayout();
    this.emitState();
  }

  setSidebarState(open: boolean, activePanel?: string): void {
    let nextPanel = this.state.activePanel;
    if (activePanel && VALID_PANELS.has(activePanel as SidebarPanelId)) {
      nextPanel = activePanel as SidebarPanelId;
    }
    this.state = {
      ...this.state,
      sidebarOpen: open,
      activePanel: nextPanel,
    };
    this.relayout();
    this.emitState();
  }

  setUiOverlayOpen(open: boolean): void {
    if (this.state.uiOverlayOpen === open) {
      return;
    }
    this.state = { ...this.state, uiOverlayOpen: open };
    this.relayout();
    this.emitState();
  }

  setCloseTabShortcutLocked(locked: boolean): void {
    if (this.state.closeTabShortcutLocked === locked) {
      return;
    }
    this.state = { ...this.state, closeTabShortcutLocked: locked };
    this.emitState();
  }

  onWindowMinimizeOrBlur(cb: () => void): Disposable {
    const handler = (): void => {
      cb();
    };
    this.baseWindow.on('minimize', handler);
    this.baseWindow.on('blur', handler);
    return {
      dispose: (): void => {
        if (!this.baseWindow.isDestroyed()) {
          this.baseWindow.off('minimize', handler);
          this.baseWindow.off('blur', handler);
        }
      },
    };
  }

  ensureTabViewInWindow(view: WebContentsView): void {
    const children = this.baseWindow.contentView.children;
    if (!children.includes(view)) {
      this.baseWindow.contentView.addChildView(view);
    }
  }

  removeTabViewFromWindow(view: WebContentsView): void {
    const children = this.baseWindow.contentView.children;
    if (children.includes(view)) {
      this.baseWindow.contentView.removeChildView(view);
    }
  }

  applyTabLayout(activeView: WebContentsView | null, isTablo: boolean): void {
    if (this.baseWindow.isDestroyed()) {
      return;
    }

    const contentBounds = this.baseWindow.getContentBounds();
    const width = Math.max(0, contentBounds.width);
    const height = Math.max(0, contentBounds.height);

    this.uiView.setBounds({ x: 0, y: 0, width, height });

    const topOffset = this.computeTopOffset();
    const leftOffset =
      !this.state.fullscreen && !this.state.topChromeHidden && this.state.quickRailOpen
        ? LEFT_RAIL_WIDTH
        : 0;
    const rightSidebarWidth = this.state.sidebarOpen ? SIDEBAR_WIDTH : 0;
    const shouldShowTab = Boolean(activeView) && !isTablo && !this.state.uiOverlayOpen;

    for (const child of this.baseWindow.contentView.children) {
      if (child === this.uiView) {
        continue;
      }
      if (shouldShowTab && child === activeView) {
        child.setBounds({
          x: leftOffset,
          y: topOffset,
          width: Math.max(0, width - leftOffset - rightSidebarWidth),
          height: Math.max(0, height - topOffset),
        });
        child.setVisible(true);
      } else {
        child.setVisible(false);
      }
    }
  }

  relayout(): void {
    if (!this.layoutProvider) {
      this.applyTabLayout(null, true);
      return;
    }
    const { activeView, isTablo } = this.layoutProvider();
    this.applyTabLayout(activeView, isTablo);
  }

  private computeTopOffset(): number {
    if (this.state.closeTabShortcutLocked && (this.state.topChromeHidden || this.state.fullscreen)) {
      // Keep the compact Game Mode HUD strip visible and clickable above the active WebContentsView.
      return FOCUS_STRIP_HEIGHT;
    }
    if (this.state.fullscreen) {
      return 0;
    }
    if (this.state.topChromeHidden) {
      // Reserve a slim exit strip while focus mode is active so the pill stays clickable on web pages.
      return this.state.focusModeActive ? FOCUS_STRIP_HEIGHT : 0;
    }
    return TOP_CHROME_HEIGHT;
  }

  private emitState(): void {
    this.notifyUi(OASIS_IPC.ui.uiStateChanged, this.getUiState());
  }
}
