import { execFile } from 'node:child_process';
import { app, shell } from 'electron';
import {
  OASIS_APP_REG_NAME,
  OASIS_PROG_ID,
  OASIS_SETTINGS_URI,
  buildDefaultBrowserRegistryEntries,
} from './default-browser-registry.ts';

export { OASIS_APP_REG_NAME, OASIS_PROG_ID, OASIS_SETTINGS_URI } from './default-browser-registry.ts';
export {
  buildDefaultBrowserRegistryEntries,
  buildLaunchCommand,
} from './default-browser-registry.ts';

export interface DefaultBrowserStatus {
  isDefault: boolean;
  registered: boolean;
  canRegister: boolean;
  executablePath: string;
  httpProgId: string | null;
  httpsProgId: string | null;
  message?: string;
}

export interface MakeDefaultResult {
  ok: boolean;
  openedSettings: boolean;
  status: DefaultBrowserStatus;
  message: string;
}

function execReg(args: string[]): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, stdout: '' });
      return;
    }
    execFile(
      'reg.exe',
      args,
      { windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        resolve({ ok: !err, stdout: typeof stdout === 'string' ? stdout : String(stdout ?? '') });
      },
    );
  });
}

async function regAdd(key: string, valueName: string | null, value: string): Promise<boolean> {
  const args = ['add', key, ...(valueName ? ['/v', valueName] : ['/ve']), '/d', value, '/f'];
  const res = await execReg(args);
  return res.ok;
}

async function regQueryValue(key: string, valueName: string): Promise<string | null> {
  const res = await execReg(['query', key, '/v', valueName]);
  if (!res.ok) {
    return null;
  }
  const line = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.toLowerCase().startsWith(valueName.toLowerCase()));
  if (!line) {
    return null;
  }
  const match = line.match(/REG_(?:SZ|EXPAND_SZ)\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export class DefaultBrowserService {
  private getExecutablePath(): string {
    return process.execPath;
  }

  canRegister(): boolean {
    return app.isPackaged && process.platform === 'win32';
  }

  async getStatus(): Promise<DefaultBrowserStatus> {
    const executablePath = this.getExecutablePath();
    const canRegister = this.canRegister();
    const httpProgId = await regQueryValue(
      'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice',
      'ProgId',
    );
    const httpsProgId = await regQueryValue(
      'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice',
      'ProgId',
    );
    const registeredValue = await regQueryValue(
      'HKCU\\Software\\RegisteredApplications',
      OASIS_APP_REG_NAME,
    );
    const registered = Boolean(registeredValue);
    const isDefault = httpProgId === OASIS_PROG_ID && httpsProgId === OASIS_PROG_ID;

    let message: string | undefined;
    if (!canRegister) {
      message = 'Регистрация браузером по умолчанию доступна только в упакованной версии Оазиса.';
    } else if (isDefault) {
      message = 'Оазис уже выбран браузером по умолчанию для HTTP и HTTPS.';
    } else if (!registered) {
      message =
        'Браузер ещё не зарегистрирован в Windows. Нажмите кнопку ниже, затем выберите «Оазис» в параметрах Windows.';
    } else {
      message =
        'Оазис зарегистрирован. Windows не позволяет менять браузер по умолчанию тихо — выберите «Оазис» в открывшемся окне параметров.';
    }

    return {
      isDefault,
      registered,
      canRegister,
      executablePath,
      httpProgId,
      httpsProgId,
      message,
    };
  }

  async register(): Promise<boolean> {
    if (!this.canRegister()) {
      throw new Error('Регистрация доступна только в упакованной версии для Windows');
    }
    const entries = buildDefaultBrowserRegistryEntries(this.getExecutablePath());
    for (const entry of entries) {
      const ok = await regAdd(entry.key, entry.valueName, entry.value);
      if (!ok) {
        throw new Error(`Не удалось записать параметр реестра: ${entry.key}`);
      }
    }
    return true;
  }

  async makeDefault(): Promise<MakeDefaultResult> {
    const executablePath = this.getExecutablePath();
    if (!this.canRegister()) {
      const status = await this.getStatus();
      return {
        ok: false,
        openedSettings: false,
        status,
        message: 'Регистрация браузером по умолчанию доступна только в упакованной версии Оазиса.',
      };
    }

    await this.register();
    let openedSettings = false;
    try {
      await shell.openExternal(OASIS_SETTINGS_URI);
      openedSettings = true;
    } catch {
      openedSettings = false;
    }

    const status = await this.getStatus();
    return {
      ok: true,
      openedSettings,
      status,
      message: openedSettings
        ? 'Оазис зарегистрирован. В открывшемся окне «Параметры Windows» выберите «Оазис» для HTTP и HTTPS.'
        : `Оазис зарегистрирован (${executablePath}), но окно параметров не открылось. Откройте «Параметры → Приложения → Приложения по умолчанию» вручную.`,
    };
  }
}
