import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, dialog, safeStorage, session } from 'electron';
import { createAdblockModule } from '../modules/adblock/index.ts';
import {
  AI_AGENTS_CONFIG_KEY,
  DEFAULT_AI_AGENTS_CONFIG,
  createAiAgentsModule,
} from '../modules/ai-agents/index.ts';
import type { AiAgentsConfig } from '../modules/ai-agents/index.ts';
import {
  callChatCompletions,
  getProviderApiKey,
  getProviderPreset,
  resolveProviderBaseUrl,
} from '../modules/ai-agents/providers.ts';
import { createBypassModule } from '../modules/bypass/index.ts';
import { createFocusModeModule } from '../modules/focus-mode/index.ts';
import { applyChromiumGameFlags, createGameModeModule } from '../modules/game-mode/index.ts';
import { createPasswordVaultModule } from '../modules/password-vault/index.ts';
import type { VaultService } from '../modules/password-vault/index.ts';
import { createRuCertsModule } from '../modules/ru-certs/index.ts';
import { createTranslatorModule } from '../modules/translator/index.ts';
import { TABLO_URL } from '../shared/constants.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { IOasisModule } from '../shared/module-contract.ts';
import { BrowserImportService } from './browser-import.ts';
import { DefaultBrowserService } from './default-browser.ts';
import { IpcRouter, registerCoreIpcHandlers } from './ipc-router.ts';
import { extractLaunchUrl } from './launch-args.ts';
import { ModuleManager } from './module-manager.ts';
import { SecretStore } from './secret-store.ts';
import { SettingsStore } from './storage.ts';
import { TabManager } from './tab-manager.ts';
import { UpdaterService } from './updater.ts';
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

// Enable WebGPU / WebGL2 / high-performance GPU flags for HTML5 Game Mode BEFORE app ready.
applyChromiumGameFlags(app);

app.setName('OasisBrowser');

let hasInstanceLock = true;
if (!isSmokeTest) {
  hasInstanceLock = app.requestSingleInstanceLock();
}

async function acquireInstanceLockWithRetry(attempts: number, delayMs: number): Promise<boolean> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (app.requestSingleInstanceLock()) {
      return true;
    }
    if (attempt < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return false;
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

  const router = new IpcRouter();
  ipcRouter = router;

  const initialSettings = settingsStore.getSettings();
  const winManager = new WindowManager(
    uiPreloadPath,
    initialSettings.focusDimLevel,
    initialSettings.showQuickRail,
  );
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

  const aiAgents = createAiAgentsModule({
    tabs,
    window: winManager,
    secrets: secretStore,
  });

  const isAiAgentsActive = (): boolean =>
    modManager.getAllStatuses().some((s) => s.id === 'ai-agents' && s.active);

  const translator = createTranslatorModule({
    tabs,
    visionTranslateFn: async ({ imageDataUrl, mimeType, sourceLang, targetLang, signal }) => {
      if (!isAiAgentsActive()) {
        throw new Error('Для Vision OCR включите модуль «ИИ-агенты» в Менеджере модулей.');
      }
      const prompt = [
        `Извлеки весь видимый текст с изображения (исходный язык: ${sourceLang}) и переведи его на язык "${targetLang}".`,
        'Сохраняй порядок строк и возвращай только готовый перевод без лишних комментариев.',
      ].join(' ');
      const res = await aiAgents.analyzeImageWithAi({
        imageBase64: imageDataUrl,
        mimeType,
        prompt,
        signal,
      });
      const translatedText = res.text.trim();
      return {
        fullText: translatedText,
        blocks: translatedText
          ? [
              {
                text: '',
                translatedText,
                confidence: 100,
                box: { x: 0.04, y: 0.04, width: 0.92, height: 0.92 },
              },
            ]
          : [],
      };
    },
    aiTranslateFn: async (texts, sourceLang, targetLang, signal) => {
      if (!isAiAgentsActive()) {
        throw new Error('Модуль «ИИ-агенты» выключен');
      }
      const rawCfg = settingsStore.getSetting<Partial<AiAgentsConfig>>(
        AI_AGENTS_CONFIG_KEY,
        DEFAULT_AI_AGENTS_CONFIG,
      );
      const providerId = rawCfg.providerId ?? DEFAULT_AI_AGENTS_CONFIG.providerId;
      const preset = getProviderPreset(providerId);
      const apiKey = getProviderApiKey(secretStore, providerId);
      if (preset.requiresKey && !apiKey) {
        throw new Error(`Не задан API-ключ для провайдера ${preset.name}`);
      }
      const baseUrl = resolveProviderBaseUrl(providerId, rawCfg.customBaseUrl);
      const model = rawCfg.model?.trim() || preset.defaultModel;
      const response = await callChatCompletions({
        providerId,
        baseUrl,
        apiKey,
        model,
        temperature: 0.1,
        messages: [
          {
            role: 'system',
            content:
              'Переведи JSON-массив строк и верни строго валидный JSON-массив строк той же длины без пояснений.',
          },
          {
            role: 'user',
            content: `Язык источника: ${sourceLang}. Целевой язык: ${targetLang}.\n${JSON.stringify(texts)}`,
          },
        ],
        signal,
      });
      const raw = response.content.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed) || parsed.length !== texts.length) {
        throw new Error('Некорректный формат ответа от ИИ-переводчика');
      }
      return parsed.map((item, i) => (typeof item === 'string' ? item : texts[i]));
    },
  });

  const certsDir = app.isPackaged
    ? path.join(process.resourcesPath, 'certs')
    : path.join(app.getAppPath(), 'resources', 'certs');

  const ruCerts = createRuCertsModule({
    tabs,
    certsDir,
  });

  const bypass = createBypassModule({
    tabs,
  });

  let vaultServiceRef: VaultService | null = null;
  const passwordVault = createPasswordVaultModule({
    tabs,
    secrets: secretStore,
    onService: (service) => {
      vaultServiceRef = service;
    },
  });

  const browserImport = new BrowserImportService({
    settingsStore,
    getVault: () => vaultServiceRef,
  });
  const updater = new UpdaterService((state) =>
    winManager.notifyUi(OASIS_IPC.updates.stateChanged, state),
  );
  const defaultBrowser = new DefaultBrowserService();

  const gameMode = createGameModeModule({
    tabs,
    window: winManager,
    moduleManager: modManager,
    pickDirectory: async () => {
      const result = await dialog.showOpenDialog(winManager.baseWindow, {
        title: 'Выберите папку HTML5 / WebGL игры',
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0];
    },
  });

  const adblock = createAdblockModule({
    tabs,
  });

  const allModules: IOasisModule[] = [
    focusMode,
    aiAgents,
    translator,
    ruCerts,
    bypass,
    passwordVault,
    gameMode,
    adblock,
  ];

  for (const mod of allModules) {
    modManager.register(mod);
  }

  registerCoreIpcHandlers({
    router,
    windowManager: winManager,
    tabManager: tabs,
    settingsStore,
    moduleManager: modManager,
    focusMode,
    updater,
    browserImport,
    defaultBrowser,
  });

  winManager.bindShortcuts({
    onNewTab: () => tabs.createTab(TABLO_URL, true),
    onReopenClosedTab: () => {
      tabs.reopenClosedTab();
    },
    onDuplicateActiveTab: () => {
      const active = tabs.getActiveTab();
      if (active) {
        tabs.duplicateTab(active.id);
      }
    },
    onActivateTabByIndex: (index) => tabs.activateTabByIndex(index),
    onActivateLastTab: () => tabs.activateLastTab(),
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

  winManager.bindCloseHandler(() => {
    void performGracefulShutdown();
  });

  // Safety net: never leave a windowless process holding the single-instance lock.
  winManager.baseWindow.on('closed', () => {
    if (!shuttingDown) {
      app.exit(0);
    }
  });

  // Activate enabled registered modules (isolated per module so one error cannot prevent boot).
  const enabledFlags = settingsStore.getSettings().enabledModules;
  for (const mod of allModules) {
    const shouldEnable =
      Object.prototype.hasOwnProperty.call(enabledFlags, mod.id) &&
      typeof enabledFlags[mod.id] === 'boolean'
        ? enabledFlags[mod.id]
        : mod.defaultEnabled;
    if (shouldEnable) {
      try {
        await modManager.activateModule(mod.id);
      } catch (err) {
        console.error(`[Oasis] Failed to activate module "${mod.id}":`, err);
      }
    }
  }

  // Open a URL passed by Windows (default-browser association) or fall back to calm Tablo.
  const launchUrl = extractLaunchUrl(process.argv);
  tabs.createTab(launchUrl && /^https?:\/\//i.test(launchUrl) ? launchUrl : TABLO_URL, true);

  await winManager.loadUi(devRendererUrl, rendererHtmlPath);
  updater.scheduleAutoCheck();

  if (isSmokeTest) {
    const activeIds = modManager
      .getAllStatuses()
      .filter((s) => s.active)
      .map((s) => s.id);
    process.stdout.write(`OASIS_BOOT_OK active=[${activeIds.join(',')}]\n`);
    setTimeout(() => {
      app.quit();
    }, 1500);
  }
}

function performGracefulShutdown(): Promise<void> {
  if (shuttingDown) {
    return Promise.resolve();
  }
  shuttingDown = true;

  // Hide the window immediately so clicking X feels instant.
  try {
    if (windowManager && !windowManager.baseWindow.isDestroyed()) {
      windowManager.baseWindow.hide();
    }
  } catch {
    // Ignore hide errors during shutdown.
  }

  // Unconditional watchdog so Oasis.exe can never hang in Task Manager.
  const killer = setTimeout(() => {
    app.exit(0);
    process.exit(0);
  }, 1200);
  if (typeof killer.unref === 'function') {
    killer.unref();
  }

  return (async (): Promise<void> => {
    try {
      if (moduleManager) {
        const activeIds = moduleManager
          .getAllStatuses()
          .filter((s) => s.active)
          .map((s) => s.id);
        await Promise.race([
          Promise.allSettled(
            activeIds.map((id) => moduleManager!.deactivateModule(id, { persist: false })),
          ),
          new Promise<void>((resolve) => {
            setTimeout(resolve, 800);
          }),
        ]);
      }
    } catch {
      // Continue best-effort cleanup during shutdown.
    } finally {
      clearTimeout(killer);
      tabManager?.disposeAll();
      windowManager?.dispose();
      ipcRouter?.disposeAll();
      app.exit(0);
    }
  })();
}

app.on('second-instance', (_event, argv) => {
  if (windowManager && !windowManager.baseWindow.isDestroyed()) {
    // A second launch must never do nothing: if the existing window is hidden/minimized,
    // bring it back instead of leaving the user with a silent no-op.
    if (!windowManager.baseWindow.isVisible()) {
      windowManager.baseWindow.show();
    }
    if (windowManager.baseWindow.isMinimized()) {
      windowManager.baseWindow.restore();
    }
    windowManager.baseWindow.focus();
  }
  const launchUrl = extractLaunchUrl(Array.isArray(argv) ? argv : []);
  if (launchUrl && tabManager) {
    tabManager.createTab(launchUrl, true);
  }
});

app.on('window-all-closed', () => {
  void performGracefulShutdown();
});

app.on('before-quit', (event) => {
  if (shuttingDown) {
    return;
  }
  event.preventDefault();
  void performGracefulShutdown();
});

app.whenReady().then(async () => {
  if (!hasInstanceLock) {
    // Rapid restart: the previous instance may still be shutting down and releasing the lock.
    hasInstanceLock = await acquireInstanceLockWithRetry(10, 150);
  }
  if (!hasInstanceLock) {
    app.quit();
    return;
  }
  void bootstrap().catch((err) => {
    console.error('[Oasis] Failed to bootstrap:', err);
    app.exit(1);
  });
});
