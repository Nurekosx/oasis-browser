import { OASIS_IPC } from '../shared/ipc-channels.ts';
import { DisposableStore } from '../shared/module-contract.ts';
import type {
  Disposable,
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
  OasisModuleId,
} from '../shared/module-contract.ts';

export interface ModuleHostBridge {
  registerIpcHandle(channel: string, handler: (...args: any[]) => any): Disposable;
  notifyUi(event: string, payload: unknown): void;
  getUserDataPath(): string;
  getSetting<T>(key: string, fallback: T): T;
  setSetting<T>(key: string, value: T): void;
  getTabManager?(): unknown;
  getWindowManager?(): unknown;
}

const ENABLED_MODULES_SETTING_KEY = 'enabledModules';

export class ModuleManager {
  private readonly host: ModuleHostBridge;
  private readonly modules: Map<OasisModuleId, IOasisModule> = new Map();
  private readonly stores: Map<OasisModuleId, DisposableStore> = new Map();
  private readonly activeIds: Set<OasisModuleId> = new Set();
  private readonly errors: Map<OasisModuleId, string> = new Map();
  private suspendedForGameMode: OasisModuleId[] = [];

  constructor(host: ModuleHostBridge) {
    this.host = host;
  }

  register(mod: IOasisModule): void {
    if (this.modules.has(mod.id)) {
      throw new Error(`Module already registered: ${mod.id}`);
    }
    this.modules.set(mod.id, mod);
  }

  async activateModule(id: OasisModuleId): Promise<void> {
    const mod = this.getRequiredModule(id);
    if (this.activeIds.has(id)) {
      return;
    }

    const store = new DisposableStore();
    this.stores.set(id, store);

    const ctx: OasisModuleContext = {
      registerDisposable: (d: Disposable): void => {
        store.add(d);
      },
      registerIpcHandle: (channel: string, handler: (...args: any[]) => any): void => {
        const handleDisposable = this.host.registerIpcHandle(channel, handler);
        store.add(handleDisposable);
      },
      registerTimer: (fn: () => void, intervalMs: number): void => {
        const timerId = setInterval(fn, intervalMs);
        store.add({
          dispose: (): void => {
            clearInterval(timerId);
          },
        });
      },
      getTabManager: (): unknown => this.host.getTabManager?.(),
      getWindowManager: (): unknown => this.host.getWindowManager?.(),
      getUserDataPath: (): string => this.host.getUserDataPath(),
      notifyUi: (event: string, payload: unknown): void => {
        this.host.notifyUi(event, payload);
      },
      getSetting: <T>(key: string, fallback: T): T => this.host.getSetting(key, fallback),
      setSetting: <T>(key: string, value: T): void => {
        this.host.setSetting(key, value);
      },
    };

    try {
      await mod.activate(ctx);
      this.activeIds.add(id);
      this.errors.delete(id);
      this.persistEnabledFlag(id, true);
      this.emitModulesChanged();
    } catch (err) {
      this.stores.delete(id);
      this.activeIds.delete(id);
      this.errors.set(id, err instanceof Error ? err.message : String(err));
      try {
        await store.disposeAll();
      } catch {
        // Keep original activation error as primary failure.
      }
      this.emitModulesChanged();
      throw err;
    }
  }

  async deactivateModule(id: OasisModuleId, options?: { persist?: boolean }): Promise<void> {
    await this.deactivateInternal(id, options?.persist !== false);
  }

  async setModuleEnabled(id: OasisModuleId, enabled: boolean): Promise<ModuleStatus> {
    const mod = this.getRequiredModule(id);
    if (enabled) {
      await this.activateModule(id);
    } else {
      await this.deactivateModule(id);
    }
    return this.buildStatus(mod);
  }

  getAllStatuses(): ModuleStatus[] {
    const result: ModuleStatus[] = [];
    for (const mod of this.modules.values()) {
      result.push(this.buildStatus(mod));
    }
    return result;
  }

  async suspendForGameMode(keepIds: OasisModuleId[] = []): Promise<OasisModuleId[]> {
    const keepSet = new Set<OasisModuleId>(keepIds);
    const toSuspend: OasisModuleId[] = [];

    for (const id of this.activeIds) {
      if (!keepSet.has(id)) {
        toSuspend.push(id);
      }
    }

    const remembered = new Set<OasisModuleId>(this.suspendedForGameMode);
    for (const id of toSuspend) {
      remembered.add(id);
    }
    this.suspendedForGameMode = Array.from(remembered);

    const errors: unknown[] = [];
    for (const id of toSuspend) {
      try {
        await this.deactivateInternal(id, false);
      } catch (err) {
        errors.push(err);
      }
    }

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(
        errors,
        `Failed to suspend ${errors.length} module(s) for game mode`,
      );
    }

    return toSuspend;
  }

  async resumeAfterGameMode(): Promise<void> {
    const toResume = this.suspendedForGameMode;
    this.suspendedForGameMode = [];

    const errors: unknown[] = [];
    for (const id of toResume) {
      if (this.modules.has(id) && !this.activeIds.has(id)) {
        try {
          await this.activateModule(id);
        } catch (err) {
          errors.push(err);
        }
      }
    }

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(
        errors,
        `Failed to resume ${errors.length} module(s) after game mode`,
      );
    }
  }

  private async deactivateInternal(id: OasisModuleId, persistDisabled: boolean): Promise<void> {
    const mod = this.getRequiredModule(id);
    const store = this.stores.get(id);
    const wasActive = this.activeIds.has(id);
    const errors: unknown[] = [];

    if (wasActive || store) {
      try {
        await mod.deactivate();
      } catch (err) {
        errors.push(err);
      }

      if (store) {
        try {
          await store.disposeAll();
        } catch (err) {
          errors.push(err);
        }
      }
    }

    this.stores.delete(id);
    this.activeIds.delete(id);

    if (errors.length > 0) {
      this.errors.set(id, errors[0] instanceof Error ? errors[0].message : String(errors[0]));
    } else {
      this.errors.delete(id);
    }

    if (persistDisabled) {
      this.persistEnabledFlag(id, false);
    }

    this.emitModulesChanged();

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(
        errors,
        `Module ${id} encountered ${errors.length} error(s) during deactivation`,
      );
    }
  }

  private getRequiredModule(id: OasisModuleId): IOasisModule {
    const mod = this.modules.get(id);
    if (!mod) {
      throw new Error(`Unknown module: ${id}`);
    }
    return mod;
  }

  private readEnabledMap(): Partial<Record<OasisModuleId, boolean>> {
    return this.host.getSetting<Partial<Record<OasisModuleId, boolean>>>(
      ENABLED_MODULES_SETTING_KEY,
      {},
    );
  }

  private isModuleEnabled(mod: IOasisModule): boolean {
    const map = this.readEnabledMap();
    if (Object.prototype.hasOwnProperty.call(map, mod.id) && typeof map[mod.id] === 'boolean') {
      return Boolean(map[mod.id]);
    }
    return mod.defaultEnabled;
  }

  private persistEnabledFlag(id: OasisModuleId, enabled: boolean): void {
    const current = this.readEnabledMap();
    this.host.setSetting<Partial<Record<OasisModuleId, boolean>>>(ENABLED_MODULES_SETTING_KEY, {
      ...current,
      [id]: enabled,
    });
  }

  private buildStatus(mod: IOasisModule): ModuleStatus {
    const base = mod.getStatus();
    const error = this.errors.get(mod.id) ?? base.error;
    const status: ModuleStatus = {
      ...base,
      id: mod.id,
      enabled: this.isModuleEnabled(mod),
      active: this.activeIds.has(mod.id),
    };
    if (error !== undefined) {
      status.error = error;
    }
    return status;
  }

  private emitModulesChanged(): void {
    this.host.notifyUi(OASIS_IPC.modules.changed, this.getAllStatuses());
  }
}
