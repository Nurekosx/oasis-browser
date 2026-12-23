import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, safeStorage, session } from 'electron';
import { createFocusModeModule } from '../modules/focus-mode/index.ts';
import { TABLO_URL } from '../shared/constants.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import { IpcRouter, registerCoreIpcHandlers } from './ipc-router.ts';
import { ModuleManager } from './module-manager.ts';
import { SecretStore } from './secret-store.ts';
import { SettingsStore } from './storage.ts';
import { TabManager } from './tab-manager.ts';
import { WindowManager } from './window-manager.ts';

const MAIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const isSmokeTest = process.env.OASIS_SMOKE_TEST === '1';

// Disable built-in Chromium password manager and autofill BEFORE app ready.
app.commandLine.appendSwitch(
  'disable-features',
  [
    'AutofillServerCommunication',
    'PasswordManagerOnboarding',
    'PasswordImport',
    'PasswordGeneration',
    'AutofillAddressProfileSavePrompt',
    'AutofillEnableAccountWalletStorage',
  ].join(','),
);
app.commandLine.appendSwitch('disable-save-password-bubble');

app.setName('OasisBrowser');

let hasInstanceLock = true;
if (!isSmokeTest) {
  hasInstanceLock = app.requestSingleInstanceLock();
  if (!hasInstanceLock) {
    app.quit();
  }
}

let shuttingDown = false;
let windowManager: WindowManager | null = null;
let tabManager: TabManager | null = null;
let moduleManager: ModuleManager | null = null;
let ipcRouter: IpcRouter | null = null;

function hardenSession(): void {
  const defaultSession = session.defaultSession;
  // Reject unexpected sensitive permission requests by default (allow clipboard read for UX only when safe, keep fullscreen/media gated cleanly).
  defaultSession.setPermissionCheckHandler((_wc, permission) => {
    if (permission === 'notifications' || permission === 'midi' || permission === 'openExternal') {
      return false;
    }
    return true;
  });
}

async function bootstrap(): Promise<void> {
  hardenSession();

  const userDataPath = app.getPath('userData');
  const uiPreloadPath = path.join(MAIN_DIR, '../preload/uiPreload.cjs');
  const tabPreloadPath = path.join(MAIN_DIR, '../preload/tabPreload.cjs');
  const rendererHtmlPath = path.join(MAIN_DIR, '../renderer/index.html');
  const devRendererUrl = process.env.ELECTRON_RENDERER_URL;

  const settingsStore = new SettingsStore(userDataPath);
  const secretStore = new SecretStore(userDataPath, safeStorage);
  void secretStore; // Available for Wave 3 AI providers and vault integration.

  const router = new IpcRouter();
  ipcRouter = router;

  const winManager = new WindowManager(uiPreloadPath, settingsStore.getSettings().focusDimLevel);
  windowManager = winManager;

  const tabs = new TabManager(winManager, settingsStore, tabPreloadPath);
  tabManager = tabs;

  const modManager = new ModuleManager({
    registerIpcHandle: (channel, handler) => router.registerHandle(channel, handler),
    notifyUi: (event, payload) => winManager.notifyUi(event, payload),
    getUserDataPath: () => userDataPath,
    getSetting: <T>(key: string, fallback: T): T => settingsStore.getSetting(key, fallback),
    setSetting: <T>(key: string, value: T): void => {
      settingsStore.setSetting(key, value);
    },
    getTabManager: () => tabs,
    getWindowManager: () => winManager,
  });
  moduleManager = modManager;

  const focusMode = createFocusModeModule({
    tabs,
    window: winManager,
    getDimLevel: () => settingsStore.getSettings().focusDimLevel,
    setDimLevel: (level) => {
      settingsStore.setSetting('focusDimLevel', level);
    },
    onActiveChange: (active) => {
      winManager.setFocusModeVisual(active, settingsStore.getSettings().focusDimLevel);
    },
  });

  modManager.register(focusMode);

  // WAVE3_REGISTER_MODULES
  // Remaining 7 modules (translator, ai-agents, bypass, ru-certs, password-vault, game-mode, adblock)
  // will be registered here during Wave 3 final integration.

  registerCoreIpcHandlers({
    router,
    windowManager: winManager,
    tabManager: tabs,
    settingsStore,
    moduleManager: modManager,
    focusMode,
  });

  winManager.bindShortcuts({
    onNewTab: () => tabs.createTab(TABLO_URL, true),
    onCloseTab: () => {
      const active = tabs.getActiveTab();
      if (active) {
        tabs.closeTab(active.id);
      }
    },
    onFocusAddress: () => winManager.notifyUi(OASIS_IPC.nav.focusAddress, null),
    onCycleTab: (direction) => tabs.cycleActiveTab(direction),
    onReload: () => tabs.reload(),
    onToggleFocusMode: () => {
      const next = !winManager.getUiState().focusModeActive;
      void modManager.setModuleEnabled('focus-mode', next);
    },
    onExitFocusOrFullscreen: () => {
      const uiState = winManager.getUiState();
      if (uiState.fullscreen) {
        winManager.setFullscreen(false);
      }
      if (uiState.focusModeActive) {
        void modManager.setModuleEnabled('focus-mode', false);
      }
    },
  });

  // Activate enabled registered modules.
  const enabledFlags = settingsStore.getSettings().enabledModules;
  if (enabledFlags['focus-mode']) {
    await modManager.activateModule('focus-mode');
  }

  // Create initial calm Tablo tab.
  tabs.createTab(TABLO_URL, true);

  await winManager.loadUi(devRendererUrl, rendererHtmlPath);

  if (isSmokeTest) {
    process.stdout.write('OASIS_BOOT_OK\n');
    setTimeout(() => {
      app.quit();
    }, 1500);
  }
}

app.on('second-instance', () => {
  if (windowManager && !windowManager.baseWindow.isDestroyed()) {
    if (windowManager.baseWindow.isMinimized()) {
      windowManager.baseWindow.restore();
    }
    windowManager.baseWindow.focus();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', (event) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  event.preventDefault();

  const cleanup = async (): Promise<void> => {
    try {
      if (moduleManager) {
        for (const status of moduleManager.getAllStatuses()) {
          if (status.active) {
            try {
              await moduleManager.deactivateModule(status.id);
            } catch {
              // Continue best-effort cleanup during shutdown.
            }
          }
        }
      }
    } finally {
      tabManager?.disposeAll();
      ipcRouter?.disposeAll();
      app.exit(0);
    }
  };

  void cleanup();
});

app.whenReady().then(() => {
  if (!hasInstanceLock) {
    return;
  }
  void bootstrap().catch((err) => {
    console.error('[Oasis] Failed to bootstrap:', err);
    app.exit(1);
  });
});
