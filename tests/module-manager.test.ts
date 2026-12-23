import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ModuleManager } from '../src/main/module-manager.ts';
import type { ModuleHostBridge } from '../src/main/module-manager.ts';
import { SettingsStore } from '../src/main/storage.ts';
import { OASIS_IPC } from '../src/shared/ipc-channels.ts';
import type {
  Disposable,
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
  OasisModuleId,
} from '../src/shared/module-contract.ts';

interface FakeHost {
  bridge: ModuleHostBridge;
  ipcHandlers: Map<string, (...args: any[]) => any>;
  removedChannels: string[];
  notifications: Array<{ event: string; payload: unknown }>;
  settings: Map<string, unknown>;
}

function createFakeHost(): FakeHost {
  const ipcHandlers = new Map<string, (...args: any[]) => any>();
  const removedChannels: string[] = [];
  const notifications: Array<{ event: string; payload: unknown }> = [];
  const settings = new Map<string, unknown>();

  const bridge: ModuleHostBridge = {
    registerIpcHandle(channel: string, handler: (...args: any[]) => any): Disposable {
      ipcHandlers.set(channel, handler);
      return {
        dispose(): void {
          ipcHandlers.delete(channel);
          removedChannels.push(channel);
        },
      };
    },
    notifyUi(event: string, payload: unknown): void {
      notifications.push({ event, payload });
    },
    getUserDataPath(): string {
      return 'C:\\OasisTestUserData';
    },
    getSetting<T>(key: string, fallback: T): T {
      return settings.has(key) ? (settings.get(key) as T) : fallback;
    },
    setSetting<T>(key: string, value: T): void {
      settings.set(key, value);
    },
  };

  return { bridge, ipcHandlers, removedChannels, notifications, settings };
}

function createMockModule(
  id: OasisModuleId,
  defaultEnabled: boolean,
  onActivate?: (ctx: OasisModuleContext) => void | Promise<void>,
  onDeactivate?: () => void | Promise<void>,
): IOasisModule {
  let active = false;
  return {
    id,
    title: `Модуль ${id}`,
    description: `Тестовый модуль ${id}`,
    defaultEnabled,
    async activate(ctx: OasisModuleContext): Promise<void> {
      if (onActivate) {
        await onActivate(ctx);
      }
      active = true;
    },
    async deactivate(): Promise<void> {
      if (onDeactivate) {
        await onDeactivate();
      }
      active = false;
    },
    getStatus(): ModuleStatus {
      return {
        id,
        enabled: active,
        active,
        summary: active ? 'Активен' : 'Отключён',
      };
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe('ModuleManager', () => {
  it('activates a module and registers its IPC handler and periodic timer', async () => {
    const host = createFakeHost();
    const manager = new ModuleManager(host.bridge);
    let ticks = 0;

    manager.register(
      createMockModule('translator', false, (ctx) => {
        ctx.registerIpcHandle(OASIS_IPC.translator.getStatus, () => ({ ok: true }));
        ctx.registerTimer(() => {
          ticks += 1;
        }, 15);
      }),
    );

    try {
      await manager.activateModule('translator');

      assert.equal(host.ipcHandlers.has(OASIS_IPC.translator.getStatus), true);
      const handler = host.ipcHandlers.get(OASIS_IPC.translator.getStatus);
      assert.deepEqual(handler?.(), { ok: true });

      await sleep(55);
      assert.ok(ticks >= 1, `Expected timer to tick at least once, got ${ticks}`);

      const status = manager.getAllStatuses().find((s) => s.id === 'translator');
      assert.ok(status);
      assert.equal(status.active, true);
      assert.equal(status.enabled, true);

      assert.equal(host.notifications.at(-1)?.event, 'modules:changed');
    } finally {
      await manager.deactivateModule('translator');
    }
  });

  it('deactivates a module, removes IPC, stops timer, and runs disposables in LIFO order despite errors', async () => {
    const host = createFakeHost();
    const manager = new ModuleManager(host.bridge);
    const disposeOrder: string[] = [];
    let ticks = 0;

    manager.register(
      createMockModule('focus-mode', false, (ctx) => {
        ctx.registerIpcHandle('focus-mode:test', () => 'ping');
        ctx.registerTimer(() => {
          ticks += 1;
        }, 15);
        ctx.registerDisposable({
          dispose(): void {
            disposeOrder.push('first');
          },
        });
        ctx.registerDisposable({
          async dispose(): Promise<void> {
            disposeOrder.push('second-throws');
            throw new Error('cleanup boom');
          },
        });
        ctx.registerDisposable({
          dispose(): void {
            disposeOrder.push('third');
          },
        });
      }),
    );

    await manager.activateModule('focus-mode');
    await sleep(40);
    assert.ok(ticks >= 1, 'Expected timer to tick while active');

    await assert.rejects(
      async () => {
        await manager.deactivateModule('focus-mode');
      },
      (err: unknown) => {
        assert.ok(err instanceof AggregateError);
        assert.equal(err.errors.length, 1);
        assert.equal((err.errors[0] as Error).message, 'cleanup boom');
        return true;
      },
    );

    assert.deepEqual(disposeOrder, ['third', 'second-throws', 'first']);
    assert.equal(host.ipcHandlers.has('focus-mode:test'), false);
    assert.deepEqual(host.removedChannels, ['focus-mode:test']);

    const ticksAfterDeactivate = ticks;
    await sleep(50);
    assert.equal(ticks, ticksAfterDeactivate, 'Timer must stop after deactivation');

    const status = manager.getAllStatuses().find((s) => s.id === 'focus-mode');
    assert.ok(status);
    assert.equal(status.active, false);
    assert.equal(status.enabled, false);
    assert.equal(host.notifications.at(-1)?.event, 'modules:changed');
  });

  it('suspends active background modules for game mode and resumes only those previously active', async () => {
    const host = createFakeHost();
    const manager = new ModuleManager(host.bridge);
    const events: string[] = [];

    const makeTracked = (id: OasisModuleId, defaultEnabled: boolean): IOasisModule =>
      createMockModule(
        id,
        defaultEnabled,
        () => {
          events.push(`activate:${id}`);
        },
        () => {
          events.push(`deactivate:${id}`);
        },
      );

    manager.register(makeTracked('game-mode', true));
    manager.register(makeTracked('translator', true));
    manager.register(makeTracked('ai-agents', true));
    manager.register(makeTracked('adblock', false));

    await manager.activateModule('game-mode');
    await manager.activateModule('translator');
    await manager.activateModule('ai-agents');
    events.length = 0;

    const suspended = await manager.suspendForGameMode(['game-mode']);
    assert.deepEqual(suspended.sort(), ['ai-agents', 'translator']);

    const afterSuspend = new Map(manager.getAllStatuses().map((s) => [s.id, s]));
    assert.equal(afterSuspend.get('game-mode')?.active, true);
    assert.equal(afterSuspend.get('translator')?.active, false);
    assert.equal(afterSuspend.get('ai-agents')?.active, false);
    assert.equal(afterSuspend.get('adblock')?.active, false);

    assert.deepEqual(events.sort(), ['deactivate:ai-agents', 'deactivate:translator']);
    events.length = 0;

    await manager.resumeAfterGameMode();

    const afterResume = new Map(manager.getAllStatuses().map((s) => [s.id, s]));
    assert.equal(afterResume.get('game-mode')?.active, true);
    assert.equal(afterResume.get('translator')?.active, true);
    assert.equal(afterResume.get('ai-agents')?.active, true);
    assert.equal(afterResume.get('adblock')?.active, false);
    assert.deepEqual(events.sort(), ['activate:ai-agents', 'activate:translator']);

    // Second resume is a safe no-op.
    events.length = 0;
    await manager.resumeAfterGameMode();
    assert.deepEqual(events, []);
  });

  it('persists moduleSettings across SettingsStore reloads without stripping unknown keys', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-storage-'));
    try {
      const first = new SettingsStore(tmpDir);
      const aiCfg = {
        providerId: 'tooken-club',
        model: 'gpt-4o-mini',
        apiMode: 'chat',
      };
      first.setSetting('aiAgentsConfig', aiCfg);
      first.setSetting('theme', 'forest');

      const reloaded = new SettingsStore(tmpDir);
      assert.equal(reloaded.getSetting('theme', 'sage'), 'forest');
      assert.deepEqual(reloaded.getSetting('aiAgentsConfig', null), aiCfg);

      // Core updateSettings preserves moduleSettings.
      reloaded.updateSettings({ focusDimLevel: 0.25 });
      const afterCoreUpdate = new SettingsStore(tmpDir);
      assert.equal(afterCoreUpdate.getSetting('focusDimLevel', 0), 0.25);
      assert.deepEqual(afterCoreUpdate.getSetting('aiAgentsConfig', null), aiCfg);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
