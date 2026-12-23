import type { ITabController } from '../../shared/host-contracts.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';
import type { VpnStatusState } from '../../shared/types.ts';
import { ManagedDpiHelper, detectRunningZapret } from './dpi-helper.ts';
import type { ZapretStatus } from './dpi-helper.ts';
import {
  DEFAULT_BYPASS_DOMAINS,
  generatePacScript,
  normalizeDomainPattern,
  toPacDataUrl,
} from './pac-generator.ts';
import { resolveBypassRouting } from './routing.ts';
import type { BypassConfig, BypassMode } from './routing.ts';

export type { BypassConfig, BypassMode } from './routing.ts';
import {
  DEFAULT_LAN_EXCLUSIONS,
  VPN_POLL_INTERVAL_MS,
  classifyNetworkAdapters,
  probeWindowsNetworkState,
} from './vpn-detector.ts';
import type { ClassifiedVpnResult, VpnProbeSnapshot } from './vpn-detector.ts';

const BYPASS_CONFIG_SETTING_KEY = 'bypass.config';
const LAN_EXCLUSIONS_SETTING_KEY = 'lanExclusions';

export interface BypassFullStatus extends VpnStatusState {
  statusMessage: string;
  mode: BypassMode;
  effectiveRouting: 'pac' | 'system' | 'direct';
  effectiveProxy: string | null;
  proxyConfigured: boolean;
  proxyUrl: string;
  targetDomains: string[];
  lanExclusions: string[];
  dohUrl: string;
  dpiBinaryPath: string;
  dpiArgs: string[];
  dpiRunning: boolean;
  dpiPid?: number;
  dpiError?: string;
  zapretRunning: boolean;
  zapretProcesses: string[];
}

export interface BypassDeps {
  tabs: ITabController;
  networkProbe?: () => Promise<VpnProbeSnapshot>;
  zapretProbe?: () => Promise<ZapretStatus>;
  pollIntervalMs?: number;
}

interface ElectronProxySessionLike {
  setProxy(config: { mode: 'system' | 'direct' | 'pac_script'; pacScript?: string }): Promise<void>;
}

const DEFAULT_BYPASS_CONFIG: BypassConfig = {
  mode: 'auto',
  proxyUrl: 'socks5://127.0.0.1:1080',
  targetDomains: [...DEFAULT_BYPASS_DOMAINS],
  dohUrl: '',
  dpiBinaryPath: '',
  dpiArgs: ['-i', '127.0.0.1', '-p', '1080'],
};

function getProxySession(tabs: ITabController): ElectronProxySessionLike | null {
  const session = tabs.getSession() as Partial<ElectronProxySessionLike> | null | undefined;
  if (!session || typeof session.setProxy !== 'function') {
    return null;
  }
  return session as ElectronProxySessionLike;
}

function sanitizeStringList(value: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function sanitizeDomains(value: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const normalized = normalizeDomainPattern(item);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function sanitizeMode(value: unknown): BypassMode | null {
  if (value === 'auto' || value === 'pac' || value === 'direct') {
    return value;
  }
  return null;
}

function parseSavedConfig(raw: unknown): BypassConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_BYPASS_CONFIG,
      targetDomains: [...DEFAULT_BYPASS_CONFIG.targetDomains],
      dpiArgs: [...DEFAULT_BYPASS_CONFIG.dpiArgs],
    };
  }
  const obj = raw as Partial<Record<keyof BypassConfig, unknown>>;
  return {
    mode: sanitizeMode(obj.mode) ?? DEFAULT_BYPASS_CONFIG.mode,
    proxyUrl: typeof obj.proxyUrl === 'string' ? obj.proxyUrl.trim() : DEFAULT_BYPASS_CONFIG.proxyUrl,
    targetDomains: sanitizeDomains(obj.targetDomains, DEFAULT_BYPASS_DOMAINS),
    dohUrl: typeof obj.dohUrl === 'string' ? obj.dohUrl.trim() : '',
    dpiBinaryPath: typeof obj.dpiBinaryPath === 'string' ? obj.dpiBinaryPath.trim() : '',
    dpiArgs: Array.isArray(obj.dpiArgs)
      ? obj.dpiArgs.filter((a): a is string => typeof a === 'string')
      : [...DEFAULT_BYPASS_CONFIG.dpiArgs],
  };
}

export function createBypassModule(deps: BypassDeps): IOasisModule {
  const dpiHelper = new ManagedDpiHelper();
  const networkProbe = deps.networkProbe ?? probeWindowsNetworkState;
  const zapretProbe = deps.zapretProbe ?? detectRunningZapret;
  const pollIntervalMs = deps.pollIntervalMs ?? VPN_POLL_INTERVAL_MS;

  let active = false;
  let generation = 0;
  let pollInFlight = false;
  let moduleCtx: OasisModuleContext | null = null;
  let config: BypassConfig = {
    ...DEFAULT_BYPASS_CONFIG,
    targetDomains: [...DEFAULT_BYPASS_CONFIG.targetDomains],
    dpiArgs: [...DEFAULT_BYPASS_CONFIG.dpiArgs],
  };
  let lanExclusions: string[] = [...DEFAULT_LAN_EXCLUSIONS];
  let lastVpn: ClassifiedVpnResult = classifyNetworkAdapters([], lanExclusions, false);
  let lastZapret: ZapretStatus = { running: false, processNames: [] };
  let effectiveRouting: 'pac' | 'system' | 'direct' = 'system';
  let lastAppliedProxyKey = '';
  let lastEmittedStatusKey = '';

  const buildFullStatus = (): BypassFullStatus => {
    const dpiStatus = dpiHelper.getStatus();
    const routing = resolveBypassRouting(config, { vpnActive: lastVpn.vpnActive });
    const bypassPaused = lastVpn.vpnActive || config.mode === 'direct';
    const statusMessage = lastVpn.vpnActive
      ? lastVpn.statusMessage
      : config.mode === 'direct'
        ? 'Прямое подключение (обход выключен)'
        : !routing.proxyConfigured
          ? 'Прокси не настроен: укажите ciadpi/byedpi или адрес прокси — обход выключен, сайты идут напрямую'
          : effectiveRouting === 'pac'
            ? lastVpn.ignoredLanAdapters.length > 0
              ? `Обход работает (LAN исключён: ${lastVpn.ignoredLanAdapters.join(', ')})`
              : 'Обход работает'
            : dpiStatus.lastError
              ? `DPI-хелпер не запущен: ${dpiStatus.lastError}`
              : 'Системный маршрут (укажите прокси для PAC)';

    return {
      vpnActive: lastVpn.vpnActive,
      activeAdapter: lastVpn.activeAdapter,
      adapterKind: lastVpn.adapterKind,
      ignoredLanAdapters: [...lastVpn.ignoredLanAdapters],
      bypassPaused,
      checkedAt: lastVpn.checkedAt,
      statusMessage,
      mode: config.mode,
      effectiveRouting,
      effectiveProxy: routing.proxyUrl,
      proxyConfigured: routing.proxyConfigured,
      proxyUrl: config.proxyUrl,
      targetDomains: [...config.targetDomains],
      lanExclusions: [...lanExclusions],
      dohUrl: config.dohUrl,
      dpiBinaryPath: config.dpiBinaryPath,
      dpiArgs: [...config.dpiArgs],
      dpiRunning: dpiStatus.running,
      dpiPid: dpiStatus.pid,
      dpiError: dpiStatus.lastError,
      zapretRunning: lastZapret.running,
      zapretProcesses: [...lastZapret.processNames],
    };
  };

  const emitStatusIfChanged = (force = false): BypassFullStatus => {
    const status = buildFullStatus();
    const key = JSON.stringify({
      vpnActive: status.vpnActive,
      activeAdapter: status.activeAdapter,
      adapterKind: status.adapterKind,
      ignoredLanAdapters: status.ignoredLanAdapters,
      bypassPaused: status.bypassPaused,
      mode: status.mode,
      effectiveRouting: status.effectiveRouting,
      effectiveProxy: status.effectiveProxy,
      proxyConfigured: status.proxyConfigured,
      proxyUrl: status.proxyUrl,
      targetDomains: status.targetDomains,
      lanExclusions: status.lanExclusions,
      dohUrl: status.dohUrl,
      dpiBinaryPath: status.dpiBinaryPath,
      dpiArgs: status.dpiArgs,
      dpiRunning: status.dpiRunning,
      dpiError: status.dpiError,
      zapretRunning: status.zapretRunning,
      zapretProcesses: status.zapretProcesses,
    });

    if (force || key !== lastEmittedStatusKey) {
      lastEmittedStatusKey = key;
      moduleCtx?.notifyUi(OASIS_IPC.bypass.statusChanged, status);
    }

    return status;
  };

  const persistConfig = (): void => {
    moduleCtx?.setSetting<BypassConfig>(BYPASS_CONFIG_SETTING_KEY, {
      ...config,
      targetDomains: [...config.targetDomains],
      dpiArgs: [...config.dpiArgs],
    });
  };

  const setSystemProxy = async (): Promise<void> => {
    const session = getProxySession(deps.tabs);
    if (!session) {
      return;
    }
    if (lastAppliedProxyKey === 'system') {
      return;
    }
    await session.setProxy({ mode: 'system' });
    lastAppliedProxyKey = 'system';
  };

  const applyRoutingState = async (restartDpi = false): Promise<void> => {
    if (!active) {
      return;
    }

    const routing = resolveBypassRouting(config, { vpnActive: lastVpn.vpnActive });

    if (routing.pause) {
      // Stop the helper and fall back to the system route. Clear the applied PAC key so the
      // routing is re-applied once the VPN disconnects; otherwise the session would stay on
      // DIRECT while the status claimed the bypass was active.
      await dpiHelper.stop();
      await setSystemProxy();
      lastAppliedProxyKey = '';
      effectiveRouting = 'system';
      return;
    }

    if (routing.startDpi) {
      if (restartDpi) {
        await dpiHelper.stop();
      }
      const started = dpiHelper.start({
        binaryPath: config.dpiBinaryPath,
        args: config.dpiArgs,
      });
      if (!started) {
        // Binary missing or refused to start: do not install a PAC that points at a dead port.
        await setSystemProxy();
        lastAppliedProxyKey = '';
        effectiveRouting = 'system';
        return;
      }
    } else {
      await dpiHelper.stop();
    }

    if (routing.proxyUrl) {
      const pacDataUrl = toPacDataUrl(generatePacScript(routing.proxyUrl, config.targetDomains));
      const proxyKey = `pac:${pacDataUrl}`;
      const session = getProxySession(deps.tabs);

      if (session && proxyKey !== lastAppliedProxyKey) {
        await session.setProxy({ mode: 'pac_script', pacScript: pacDataUrl });
        lastAppliedProxyKey = proxyKey;
      }
      effectiveRouting = 'pac';
      return;
    }

    await setSystemProxy();
    lastAppliedProxyKey = '';
    effectiveRouting = 'system';
  };

  const runPoll = async (forceEmit = false): Promise<BypassFullStatus> => {
    if (!active) {
      return buildFullStatus();
    }
    if (pollInFlight) {
      return buildFullStatus();
    }

    pollInFlight = true;
    const pollGen = generation;

    try {
      const [snapshot, zapret] = await Promise.all([
        networkProbe(),
        zapretProbe(),
      ]);

      if (!active || pollGen !== generation) {
        return buildFullStatus();
      }

      lastVpn = classifyNetworkAdapters(
        snapshot.adapters,
        lanExclusions,
        snapshot.systemProxy.enabled,
        snapshot.systemProxy.server,
      );
      lastZapret = zapret;

      await applyRoutingState(false);

      if (!active || pollGen !== generation) {
        return buildFullStatus();
      }

      return emitStatusIfChanged(forceEmit);
    } finally {
      pollInFlight = false;
    }
  };

  const cleanup = async (): Promise<void> => {
    active = false;
    generation += 1;
    await dpiHelper.stop();
    lastAppliedProxyKey = '';
    effectiveRouting = 'system';
    const session = getProxySession(deps.tabs);
    if (session) {
      await session.setProxy({ mode: 'system' });
    }
    moduleCtx = null;
  };

  return {
    id: 'bypass',
    title: 'Гибридный обход и детектор VPN',
    description:
      'Умный доменный роутинг (РФ всегда DIRECT), мониторинг zapret / опциональный ciadpi и автопауза при активном интернет-VPN с исключением LAN.',
    defaultEnabled: true,

    async activate(ctx: OasisModuleContext): Promise<void> {
      active = true;
      generation += 1;
      moduleCtx = ctx;
      lastAppliedProxyKey = '';
      lastEmittedStatusKey = '';

      config = parseSavedConfig(ctx.getSetting<unknown>(BYPASS_CONFIG_SETTING_KEY, DEFAULT_BYPASS_CONFIG));
      lanExclusions = sanitizeStringList(
        ctx.getSetting<unknown>(LAN_EXCLUSIONS_SETTING_KEY, DEFAULT_LAN_EXCLUSIONS),
        DEFAULT_LAN_EXCLUSIONS,
      );
      lastVpn = classifyNetworkAdapters([], lanExclusions, false);

      ctx.registerIpcHandle(OASIS_IPC.bypass.getStatus, async () => buildFullStatus());

      ctx.registerIpcHandle(OASIS_IPC.bypass.setMode, async (payload: unknown) => {
        const rawMode =
          payload && typeof payload === 'object' && 'mode' in payload
            ? (payload as { mode?: unknown }).mode
            : payload;
        const nextMode = sanitizeMode(rawMode);
        if (!nextMode) {
          throw new Error('Некорректный режим обхода (ожидается "auto", "pac" или "direct")');
        }
        config = { ...config, mode: nextMode };
        persistConfig();
        await applyRoutingState(false);
        return emitStatusIfChanged(true);
      });

      ctx.registerIpcHandle(OASIS_IPC.bypass.setProxy, async (payload: unknown) => {
        let dpiChanged = false;
        if (typeof payload === 'string') {
          config = { ...config, proxyUrl: payload.trim() };
        } else if (payload && typeof payload === 'object') {
          const patch = payload as Partial<BypassConfig>;
          if (typeof patch.proxyUrl === 'string') {
            config = { ...config, proxyUrl: patch.proxyUrl.trim() };
          }
          if (typeof patch.dohUrl === 'string') {
            config = { ...config, dohUrl: patch.dohUrl.trim() };
          }
          if (typeof patch.dpiBinaryPath === 'string') {
            const nextBin = patch.dpiBinaryPath.trim();
            dpiChanged = dpiChanged || nextBin !== config.dpiBinaryPath;
            config = { ...config, dpiBinaryPath: nextBin };
          }
          if (Array.isArray(patch.dpiArgs)) {
            const nextArgs = patch.dpiArgs.filter((a): a is string => typeof a === 'string');
            dpiChanged = dpiChanged || JSON.stringify(nextArgs) !== JSON.stringify(config.dpiArgs);
            config = { ...config, dpiArgs: nextArgs };
          }
        }
        persistConfig();
        await applyRoutingState(dpiChanged);
        return emitStatusIfChanged(true);
      });

      ctx.registerIpcHandle(OASIS_IPC.bypass.updateRules, async (payload: unknown) => {
        let dpiChanged = false;
        if (Array.isArray(payload)) {
          config = { ...config, targetDomains: sanitizeDomains(payload, []) };
        } else if (payload && typeof payload === 'object') {
          const patch = payload as Partial<BypassConfig>;
          if (Array.isArray(patch.targetDomains)) {
            config = { ...config, targetDomains: sanitizeDomains(patch.targetDomains, []) };
          }
          if (typeof patch.dohUrl === 'string') {
            config = { ...config, dohUrl: patch.dohUrl.trim() };
          }
          if (typeof patch.dpiBinaryPath === 'string') {
            const nextBin = patch.dpiBinaryPath.trim();
            dpiChanged = dpiChanged || nextBin !== config.dpiBinaryPath;
            config = { ...config, dpiBinaryPath: nextBin };
          }
          if (Array.isArray(patch.dpiArgs)) {
            const nextArgs = patch.dpiArgs.filter((a): a is string => typeof a === 'string');
            dpiChanged = dpiChanged || JSON.stringify(nextArgs) !== JSON.stringify(config.dpiArgs);
            config = { ...config, dpiArgs: nextArgs };
          }
        }
        persistConfig();
        await applyRoutingState(dpiChanged);
        return emitStatusIfChanged(true);
      });

      ctx.registerIpcHandle(OASIS_IPC.bypass.updateLanExclusions, async (payload: unknown) => {
        const rawList =
          payload && typeof payload === 'object' && 'lanExclusions' in payload
            ? (payload as { lanExclusions?: unknown }).lanExclusions
            : payload;
        lanExclusions = sanitizeStringList(rawList, DEFAULT_LAN_EXCLUSIONS);
        ctx.setSetting<string[]>(LAN_EXCLUSIONS_SETTING_KEY, lanExclusions);
        return runPoll(true);
      });

      ctx.registerTimer(() => {
        void runPoll(false);
      }, pollIntervalMs);

      ctx.registerDisposable({
        dispose: async (): Promise<void> => {
          await cleanup();
        },
      });

      void runPoll(true);
    },

    async deactivate(): Promise<void> {
      await cleanup();
    },

    getStatus(): ModuleStatus {
      if (!active) {
        return {
          id: 'bypass',
          enabled: false,
          active: false,
          summary: 'Отключён',
        };
      }

      const full = buildFullStatus();
      return {
        id: 'bypass',
        enabled: true,
        active: true,
        summary: full.statusMessage,
      };
    },
  };
}
