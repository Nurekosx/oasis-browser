import type { ModuleManager } from '../../main/module-manager.ts';
import type { ITabController, IWindowController } from '../../shared/host-contracts.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
  OasisModuleId,
} from '../../shared/module-contract.ts';
import { LocalGameServer } from './local-game-server.ts';
import type { GameServerInfo } from './local-game-server.ts';

const METRICS_INTERVAL_MS = 2_000;
const KEEP_ACTIVE_MODULES: OasisModuleId[] = ['game-mode', 'bypass', 'ru-certs'];

export interface ChromiumAppCommandLineLike {
  commandLine: {
    appendSwitch(switchName: string, value?: string): void;
  };
}

export const CHROMIUM_GAME_FLAGS: ReadonlyArray<readonly [string] | readonly [string, string]> =
  Object.freeze([
    ['enable-unsafe-webgpu'] as const,
    ['enable-webgl'] as const,
    ['enable-webgl2-compute-context'] as const,
    ['ignore-gpu-blocklist'] as const,
    ['enable-gpu-rasterization'] as const,
    ['enable-zero-copy'] as const,
    ['enable-oop-rasterization'] as const,
    ['force_high_performance_gpu'] as const,
    ['enable-features', 'WebGPU,CanvasOopRasterization'] as const,
  ]);

export function applyChromiumGameFlags(appLike: ChromiumAppCommandLineLike): void {
  for (const entry of CHROMIUM_GAME_FLAGS) {
    if (entry.length === 2) {
      appLike.commandLine.appendSwitch(entry[0], entry[1]);
    } else {
      appLike.commandLine.appendSwitch(entry[0]);
    }
  }
}

export interface GameModeMetrics {
  fps: number | null;
  rssMb: number;
  heapUsedMb: number;
  suspendedTabs: number;
  suspendedModules: OasisModuleId[];
  updatedAt: number;
}

export interface GameModeStatus {
  enabled: boolean;
  fullscreen: boolean;
  closeTabShortcutLocked: boolean;
  backgroundThrottlingDisabled: boolean;
  metrics: GameModeMetrics;
  server: GameServerInfo | null;
}

export interface GameModeModuleDeps {
  tabs: ITabController;
  window: IWindowController;
  moduleManager: ModuleManager;
  pickDirectory?: () => Promise<string | null>;
}

const FPS_PROBE_SCRIPT = `(() => new Promise((resolve) => {
  const start = performance.now();
  let frames = 0;
  const tick = (now) => {
    frames += 1;
    if (now - start >= 250 || frames >= 30) {
      const elapsed = Math.max(1, now - start);
      resolve(Math.min(240, Math.round((frames * 1000) / elapsed)));
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}))()`;

function readProcessMemoryMb(): { rssMb: number; heapUsedMb: number } {
  const usage = process.memoryUsage();
  return {
    rssMb: Math.round(usage.rss / (1024 * 1024)),
    heapUsedMb: Math.round(usage.heapUsed / (1024 * 1024)),
  };
}

export function createGameModeModule(deps: GameModeModuleDeps): IOasisModule {
  const server = new LocalGameServer();
  let active = false;
  let moduleCtx: OasisModuleContext | null = null;
  let gameModeEnabled = false;
  let fullscreenEnabled = false;
  let closeTabShortcutLocked = false;
  let backgroundThrottlingDisabled = false;
  let suspendedTabsCount = 0;
  let suspendedModules: OasisModuleId[] = [];
  let lastFps: number | null = null;
  let samplingInFlight = false;

  const buildStatus = (): GameModeStatus => {
    const mem = readProcessMemoryMb();
    return {
      enabled: gameModeEnabled,
      fullscreen: fullscreenEnabled,
      closeTabShortcutLocked,
      backgroundThrottlingDisabled,
      metrics: {
        fps: lastFps,
        rssMb: mem.rssMb,
        heapUsedMb: mem.heapUsedMb,
        suspendedTabs: suspendedTabsCount,
        suspendedModules: [...suspendedModules],
        updatedAt: Date.now(),
      },
      server: server.getInfo(),
    };
  };

  const emitStatus = (): GameModeStatus => {
    const status = buildStatus();
    if (moduleCtx) {
      moduleCtx.notifyUi(OASIS_IPC.gameMode.statusChanged, status);
    }
    return status;
  };

  const enableGameMode = async (options?: { fullscreen?: boolean }): Promise<GameModeStatus> => {
    const wantFullscreen = options?.fullscreen ?? true;
    suspendedModules = await deps.moduleManager.suspendForGameMode(KEEP_ACTIVE_MODULES);
    suspendedTabsCount = deps.tabs.suspendBackgroundTabs();
    deps.tabs.setActiveTabBackgroundThrottling(false);
    backgroundThrottlingDisabled = true;

    deps.window.setCloseTabShortcutLocked(true);
    closeTabShortcutLocked = true;

    if (wantFullscreen) {
      deps.window.setTopChromeHidden(true);
      deps.window.setFullscreen(true);
      fullscreenEnabled = true;
    }

    gameModeEnabled = true;
    return emitStatus();
  };

  const disableGameMode = async (resumeModules: boolean): Promise<GameModeStatus> => {
    await server.stop();

    if (suspendedTabsCount > 0 || gameModeEnabled) {
      deps.tabs.resumeSuspendedTabs();
      suspendedTabsCount = 0;
    }

    deps.tabs.setActiveTabBackgroundThrottling(true);
    backgroundThrottlingDisabled = false;

    deps.window.setCloseTabShortcutLocked(false);
    closeTabShortcutLocked = false;

    if (fullscreenEnabled) {
      deps.window.setFullscreen(false);
      deps.window.setTopChromeHidden(false);
      fullscreenEnabled = false;
    }

    gameModeEnabled = false;
    lastFps = null;

    if (resumeModules) {
      await deps.moduleManager.resumeAfterGameMode();
      suspendedModules = [];
    }

    return emitStatus();
  };

  const sampleMetrics = async (): Promise<void> => {
    if (!gameModeEnabled || samplingInFlight) {
      return;
    }
    samplingInFlight = true;
    try {
      const activeTab = deps.tabs.getActiveTab();
      if (activeTab && !activeTab.url.startsWith('oasis://')) {
        const measured = await deps.tabs.executeInActiveTab<number>(FPS_PROBE_SCRIPT);
        if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) {
          lastFps = measured;
        }
      } else {
        lastFps = null;
      }
      emitStatus();
    } catch {
      lastFps = null;
      emitStatus();
    } finally {
      samplingInFlight = false;
    }
  };

  return {
    id: 'game-mode',
    title: 'Игровой режим HTML5',
    description:
      'Максимум GPU/RAM для WebGL/WebGPU/WASM, заморозка фоновых вкладок, защита Ctrl+W и локальный сервер с заголовками COOP/COEP.',
    defaultEnabled: false,

    async activate(ctx: OasisModuleContext): Promise<void> {
      moduleCtx = ctx;
      active = true;

      ctx.registerIpcHandle(OASIS_IPC.gameMode.getStatus, () => buildStatus());

      ctx.registerIpcHandle(
        OASIS_IPC.gameMode.toggle,
        async (payload?: boolean | { enabled?: boolean; fullscreen?: boolean }) => {
          const targetEnabled =
            typeof payload === 'boolean'
              ? payload
              : typeof payload?.enabled === 'boolean'
                ? payload.enabled
                : !gameModeEnabled;

          if (targetEnabled) {
            return enableGameMode({
              fullscreen: typeof payload === 'object' ? payload?.fullscreen : true,
            });
          }
          return disableGameMode(true);
        },
      );

      ctx.registerIpcHandle(OASIS_IPC.gameMode.suspendBackground, () => {
        const count = deps.tabs.suspendBackgroundTabs();
        suspendedTabsCount = count;
        const status = emitStatus();
        return { suspendedTabs: count, status };
      });

      ctx.registerIpcHandle(OASIS_IPC.gameMode.resumeBackground, () => {
        const count = deps.tabs.resumeSuspendedTabs();
        suspendedTabsCount = 0;
        const status = emitStatus();
        return { resumedTabs: count, status };
      });

      ctx.registerIpcHandle(OASIS_IPC.gameMode.startLocalServer, async (folderPath?: string) => {
        let chosenPath = typeof folderPath === 'string' && folderPath.trim() ? folderPath : null;
        if (!chosenPath && deps.pickDirectory) {
          chosenPath = await deps.pickDirectory();
        }
        if (!chosenPath) {
          return { started: false, server: null, status: buildStatus() };
        }

        const info = await server.start(chosenPath);
        deps.tabs.createTab(info.url, true);
        deps.tabs.setActiveTabBackgroundThrottling(false);
        backgroundThrottlingDisabled = true;

        const status = emitStatus();
        return { started: true, server: info, status };
      });

      ctx.registerIpcHandle(OASIS_IPC.gameMode.stopLocalServer, async () => {
        await server.stop();
        const status = emitStatus();
        return { stopped: true, status };
      });

      ctx.registerTimer(() => {
        void sampleMetrics();
      }, METRICS_INTERVAL_MS);

      ctx.registerDisposable({
        async dispose(): Promise<void> {
          await server.stop();
        },
      });
    },

    async deactivate(): Promise<void> {
      try {
        await disableGameMode(true);
      } finally {
        moduleCtx = null;
        active = false;
      }
    },

    getStatus(): ModuleStatus {
      const serverInfo = server.getInfo();
      const summary = !active
        ? 'Игровой режим отключён'
        : gameModeEnabled
          ? `Активен (${suspendedTabsCount} вкл. заморожено${serverInfo ? ', локальный сервер' : ''})`
          : serverInfo
            ? `Локальный сервер ${serverInfo.host}:${serverInfo.port}`
            : 'Готов к запуску';

      return {
        id: 'game-mode',
        enabled: active,
        active,
        summary,
      };
    },
  };
}

export { LocalGameServer } from './local-game-server.ts';
export type { GameServerInfo } from './local-game-server.ts';
