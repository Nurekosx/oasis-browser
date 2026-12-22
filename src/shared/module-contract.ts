export type OasisModuleId =
  | 'translator'
  | 'ai-agents'
  | 'bypass'
  | 'ru-certs'
  | 'password-vault'
  | 'game-mode'
  | 'focus-mode'
  | 'adblock';

export interface Disposable {
  dispose(): void | Promise<void>;
}

export interface ModuleStatus {
  id: OasisModuleId;
  enabled: boolean;
  active: boolean;
  summary: string;
  memoryKb?: number;
  error?: string;
}

export interface OasisModuleContext {
  registerDisposable(d: Disposable): void;
  registerIpcHandle(channel: string, handler: (...args: any[]) => any): void;
  registerTimer(fn: () => void, intervalMs: number): void;
  getTabManager(): unknown;
  getWindowManager(): unknown;
  getUserDataPath(): string;
  notifyUi(event: string, payload: unknown): void;
  getSetting<T>(key: string, fallback: T): T;
  setSetting<T>(key: string, value: T): void;
}

export interface IOasisModule {
  readonly id: OasisModuleId;
  readonly title: string;
  readonly description: string;
  readonly defaultEnabled: boolean;
  activate(ctx: OasisModuleContext): Promise<void>;
  deactivate(): Promise<void>;
  getStatus(): ModuleStatus;
}

export class DisposableStore {
  private items: Disposable[] = [];

  add(d: Disposable): void {
    this.items.push(d);
  }

  get size(): number {
    return this.items.length;
  }

  async disposeAll(): Promise<void> {
    const snapshot = this.items;
    this.items = [];
    const errors: unknown[] = [];

    for (let i = snapshot.length - 1; i >= 0; i -= 1) {
      try {
        await snapshot[i].dispose();
      } catch (err) {
        errors.push(err);
      }
    }

    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        `DisposableStore: failed to dispose ${errors.length} resource(s)`,
      );
    }
  }
}
