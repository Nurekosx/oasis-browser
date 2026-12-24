import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { app } from 'electron';

// Имя не `require`: в собранном ESM-бандле electron-vite уже объявляет `require` на верхнем уровне.
const nodeRequire = createRequire(import.meta.url);

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  progressPercent?: number;
  message?: string;
  autoUpdateSupported: boolean;
  canCheck: boolean;
  canDownload: boolean;
  canInstall: boolean;
}

export type UpdaterNotify = (state: UpdateState) => void;

interface ElectronAutoUpdater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  on(event: string, listener: (...args: unknown[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

type UpdateInfoLike = { version?: string };
type ProgressInfoLike = { percent?: number };

/**
 * Обёртка над electron-updater: проверка, загрузка и установка обновлений
 * из GitHub Releases. В распакованной (win-unpacked) сборке без app-update.yml
 * автообновление недоступно — состояние честно сообщает об этом.
 */
export class UpdaterService {
  private readonly notify: UpdaterNotify;
  private readonly autoUpdater: ElectronAutoUpdater | null;
  private state: UpdateState;
  private autoCheckTimer: NodeJS.Timeout | null = null;

  constructor(notify: UpdaterNotify) {
    this.notify = notify;
    const currentVersion = app.getVersion();
    const supported = this.detectSupported();

    this.state = {
      status: supported ? 'idle' : 'unsupported',
      currentVersion,
      autoUpdateSupported: supported,
      canCheck: supported,
      canDownload: false,
      canInstall: false,
      message: supported
        ? undefined
        : 'Автообновление работает в установленной версии (NSIS). Эта распакованная сборка обновляется вручную.',
    };

    if (supported) {
      const mod = nodeRequire('electron-updater') as { autoUpdater: ElectronAutoUpdater };
      this.autoUpdater = mod.autoUpdater;
      this.autoUpdater.autoDownload = false;
      this.autoUpdater.autoInstallOnAppQuit = true;
      try {
        this.autoUpdater.logger = null;
      } catch {
        // Игнорируем, если logger недоступен для записи.
      }
      this.bindEvents();
    } else {
      this.autoUpdater = null;
    }
  }

  private detectSupported(): boolean {
    if (!app.isPackaged || process.platform !== 'win32') {
      return false;
    }
    try {
      // Портативная распаковка (release/win-unpacked) не поддерживает автообновление:
      // для неё нужен установщик NSIS с app-update.yml.
      const exeDir = path.dirname(process.execPath);
      if (/(^|[\\/])win-unpacked([\\/]|$)/i.test(exeDir)) {
        return false;
      }
      return fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
    } catch {
      return false;
    }
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<UpdateState>): void {
    const next: UpdateState = { ...this.state, ...patch };
    const supported = next.autoUpdateSupported;
    next.canCheck =
      supported && next.status !== 'checking' && next.status !== 'downloading' && next.status !== 'downloaded';
    next.canDownload = supported && next.status === 'available';
    next.canInstall = supported && next.status === 'downloaded';
    this.state = next;
    this.notify(this.getState());
  }

  private bindEvents(): void {
    const updater = this.autoUpdater;
    if (!updater) {
      return;
    }

    updater.on('checking-for-update', () => {
      this.setState({ status: 'checking', message: undefined });
    });

    updater.on('update-available', (info: unknown) => {
      const version = (info as UpdateInfoLike | undefined)?.version;
      this.setState({
        status: 'available',
        latestVersion: typeof version === 'string' ? version : undefined,
        progressPercent: 0,
        message: version ? `Доступна версия ${version}` : 'Доступно обновление',
      });
    });

    updater.on('update-not-available', () => {
      this.setState({
        status: 'not-available',
        latestVersion: undefined,
        message: 'Установлена последняя версия',
      });
    });

    updater.on('download-progress', (progress: unknown) => {
      const percent = (progress as ProgressInfoLike | undefined)?.percent;
      const value = typeof percent === 'number' && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
      this.setState({
        status: 'downloading',
        progressPercent: value,
        message: `Загрузка обновления: ${Math.round(value)}%`,
      });
    });

    updater.on('update-downloaded', (info: unknown) => {
      const version = (info as UpdateInfoLike | undefined)?.version;
      this.setState({
        status: 'downloaded',
        latestVersion: typeof version === 'string' ? version : this.state.latestVersion,
        progressPercent: 100,
        message: 'Обновление скачано. Перезапустите Оазис, чтобы установить его.',
      });
    });

    updater.on('error', (err: unknown) => {
      const raw = err instanceof Error ? err.message : String(err);
      this.setState({
        status: 'error',
        message: raw && raw.length > 0 ? raw : 'Ошибка проверки обновлений',
      });
    });
  }

  scheduleAutoCheck(delayMs = 12000): void {
    if (!this.autoUpdater || this.autoCheckTimer) {
      return;
    }
    this.autoCheckTimer = setTimeout(() => {
      this.autoCheckTimer = null;
      if (this.state.status === 'idle') {
        void this.check();
      }
    }, delayMs);
    if (typeof this.autoCheckTimer.unref === 'function') {
      this.autoCheckTimer.unref();
    }
  }

  async check(): Promise<UpdateState> {
    if (!this.autoUpdater) {
      return this.getState();
    }
    if (this.state.status === 'checking' || this.state.status === 'downloading' || this.state.status === 'downloaded') {
      return this.getState();
    }
    this.setState({ status: 'checking', message: 'Проверка обновлений…' });
    try {
      await this.autoUpdater.checkForUpdates();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.setState({ status: 'error', message: raw || 'Не удалось проверить обновления' });
    }
    return this.getState();
  }

  async download(): Promise<UpdateState> {
    if (!this.autoUpdater) {
      return this.getState();
    }
    if (this.state.status !== 'available') {
      return this.getState();
    }
    this.setState({ status: 'downloading', progressPercent: 0, message: 'Загрузка обновления…' });
    try {
      await this.autoUpdater.downloadUpdate();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.setState({ status: 'error', message: raw || 'Не удалось скачать обновление' });
    }
    return this.getState();
  }

  install(): { ok: boolean; message?: string } {
    if (!this.autoUpdater || this.state.status !== 'downloaded') {
      return { ok: false, message: 'Обновление ещё не скачано' };
    }
    setTimeout(() => {
      try {
        this.autoUpdater?.quitAndInstall(false, true);
      } catch {
        // Приложение завершается штатно; ошибки не должны ронять процесс.
      }
    }, 150);
    return { ok: true };
  }
}
