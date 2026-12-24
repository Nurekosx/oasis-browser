import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SecretStore } from '../../main/secret-store.ts';
import type { ITabController } from '../../shared/host-contracts.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';
import {
  DEVICE_KEY_LENGTH_BYTES,
  VAULT_DEVICE_KEY_SECRET_NAME,
  VAULT_FILENAME,
  decryptVaultContainer,
  deriveVaultKey,
  encryptVaultEntries,
  generateSalt,
  generateStrongPassword,
  isExactOriginMatch,
  normalizeOrigin,
  readVaultContainer,
  writeVaultContainerAtomic,
  zeroBuffer,
} from './vault-crypto.ts';
import type { PasswordGeneratorOptions, VaultEntry } from './vault-crypto.ts';

const MIN_MASTER_PASSWORD_LENGTH = 8;
const CLEAR_HINTS_CHANNEL = 'vault:clear-hints';

export interface VaultEntrySummary {
  id: string;
  title: string;
  origin: string;
  username: string;
  hasNotes: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface VaultSaveEntryInput {
  id?: string;
  title: string;
  origin: string;
  username: string;
  password: string;
  notes?: string;
}

export interface VaultImportEntryInput {
  origin: string;
  username: string;
  password: string;
  title?: string;
  notes?: string;
}

export interface VaultImportResult {
  imported: number;
  skippedDuplicate: number;
  skippedInvalid: number;
}

export interface VaultStatus {
  exists: boolean;
  unlocked: boolean;
  deviceBound: boolean;
  entryCount: number;
  lastUnlockedAt: number | null;
  vaultPath: string;
  activeTabOrigin: string | null;
}

export interface VaultServiceOptions {
  vaultFilePath: string;
  secrets?: SecretStore;
}

export interface PasswordVaultModuleDeps {
  tabs: ITabController;
  secrets?: SecretStore;
  /** Отдаёт созданный VaultService основному процессу (для импорта без передачи паролей через IPC). */
  onService?: (service: VaultService | null) => void;
}

export class VaultService {
  private readonly vaultFilePath: string;
  private readonly secrets?: SecretStore;
  private keyBuffer: Buffer | null = null;
  private saltBuffer: Buffer | null = null;
  private deviceBound = false;
  private entries: VaultEntry[] = [];
  private lastUnlockedAt: number | null = null;

  constructor(options: VaultServiceOptions) {
    this.vaultFilePath = options.vaultFilePath;
    this.secrets = options.secrets;
  }

  get filePath(): string {
    return this.vaultFilePath;
  }

  exists(): boolean {
    return fs.existsSync(this.vaultFilePath);
  }

  isUnlocked(): boolean {
    return this.keyBuffer !== null && this.saltBuffer !== null;
  }

  getStatus(activeTabUrl?: string | null): VaultStatus {
    const fileExists = this.exists();
    let deviceBound = this.deviceBound;
    if (!this.isUnlocked() && fileExists) {
      try {
        deviceBound = readVaultContainer(this.vaultFilePath).deviceBound;
      } catch {
        deviceBound = false;
      }
    }

    return {
      exists: fileExists,
      unlocked: this.isUnlocked(),
      deviceBound,
      entryCount: this.isUnlocked() ? this.entries.length : 0,
      lastUnlockedAt: this.lastUnlockedAt,
      vaultPath: this.vaultFilePath,
      activeTabOrigin: activeTabUrl ? normalizeOrigin(activeTabUrl) : null,
    };
  }

  setup(masterPassword: string, options?: { deviceBound?: boolean }): VaultStatus {
    if (this.exists()) {
      throw new Error('Сейф паролей уже создан');
    }
    if (typeof masterPassword !== 'string' || masterPassword.length < MIN_MASTER_PASSWORD_LENGTH) {
      throw new Error(
        `Мастер-пароль должен содержать не менее ${MIN_MASTER_PASSWORD_LENGTH} символов`,
      );
    }

    const deviceBound = Boolean(options?.deviceBound);
    const deviceKey = deviceBound ? this.getOrCreateDeviceKey() : null;
    const salt = generateSalt();
    let derivedKey: Buffer | null = null;

    try {
      derivedKey = deriveVaultKey(masterPassword, salt, deviceKey);
      const container = encryptVaultEntries([], derivedKey, salt, deviceBound);
      writeVaultContainerAtomic(this.vaultFilePath, container);

      this.lock();
      this.keyBuffer = derivedKey;
      derivedKey = null;
      this.saltBuffer = salt;
      this.deviceBound = deviceBound;
      this.entries = [];
      const now = Date.now();
      this.lastUnlockedAt = now;
    } finally {
      zeroBuffer(deviceKey);
      zeroBuffer(derivedKey);
    }

    return this.getStatus();
  }

  unlock(masterPassword: string): VaultStatus {
    if (!this.exists()) {
      throw new Error('Сейф паролей ещё не создан');
    }
    if (typeof masterPassword !== 'string' || masterPassword.length === 0) {
      throw new Error('Введите мастер-пароль');
    }

    const container = readVaultContainer(this.vaultFilePath);
    const salt = Buffer.from(container.salt, 'base64');
    const deviceKey = container.deviceBound ? this.loadExistingDeviceKey() : null;
    let candidateKey: Buffer | null = null;

    try {
      candidateKey = deriveVaultKey(masterPassword, salt, deviceKey);
      const decodedEntries = decryptVaultContainer(container, candidateKey);

      this.lock();
      this.keyBuffer = candidateKey;
      candidateKey = null;
      this.saltBuffer = salt;
      this.deviceBound = container.deviceBound;
      this.entries = decodedEntries;
      const now = Date.now();
      this.lastUnlockedAt = now;
    } finally {
      zeroBuffer(deviceKey);
      zeroBuffer(candidateKey);
    }

    return this.getStatus();
  }

  changeMasterPassword(currentPassword: string, newPassword: string): VaultStatus {
    if (!this.exists()) {
      throw new Error('Сейф паролей ещё не создан');
    }
    if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
      throw new Error('Введите текущий мастер-пароль');
    }
    if (typeof newPassword !== 'string' || newPassword.length < MIN_MASTER_PASSWORD_LENGTH) {
      throw new Error(
        `Новый мастер-пароль должен содержать не менее ${MIN_MASTER_PASSWORD_LENGTH} символов`,
      );
    }
    if (newPassword.length > 256) {
      throw new Error('Новый мастер-пароль слишком длинный (максимум 256 символов)');
    }
    if (newPassword === currentPassword) {
      throw new Error('Новый мастер-пароль должен отличаться от текущего');
    }

    // Смена пароля доступна и из заблокированного состояния: текущий пароль
    // проверяется расшифровкой существующего контейнера (GCM-тег).
    const wasUnlocked = this.isUnlocked();
    const container = readVaultContainer(this.vaultFilePath);
    const oldSalt = Buffer.from(container.salt, 'base64');
    const deviceKey = container.deviceBound ? this.loadExistingDeviceKey() : null;
    let oldKey: Buffer | null = null;
    let newKey: Buffer | null = null;
    let newSalt: Buffer | null = null;

    try {
      oldKey = deriveVaultKey(currentPassword, oldSalt, deviceKey);
      const entries = decryptVaultContainer(container, oldKey);

      newSalt = generateSalt();
      newKey = deriveVaultKey(newPassword, newSalt, deviceKey);

      const nextContainer = encryptVaultEntries(entries, newKey, newSalt, container.deviceBound);
      const verifiedEntries = decryptVaultContainer(nextContainer, newKey);
      if (verifiedEntries.length !== entries.length) {
        throw new Error('Проверка нового контейнера сейфа не пройдена');
      }

      // Атомарная запись с fsync и rename: при сбое старый файл остаётся нетронутым.
      writeVaultContainerAtomic(this.vaultFilePath, nextContainer);

      // Только после успешной записи переключаем состояние в памяти на новый ключ.
      if (this.keyBuffer) {
        zeroBuffer(this.keyBuffer);
        this.keyBuffer = null;
      }
      if (this.saltBuffer) {
        zeroBuffer(this.saltBuffer);
        this.saltBuffer = null;
      }
      this.deviceBound = container.deviceBound;
      if (wasUnlocked) {
        this.keyBuffer = newKey;
        newKey = null;
        this.saltBuffer = newSalt;
        newSalt = null;
        this.entries = verifiedEntries;
        const now = Date.now();
        this.lastUnlockedAt = now;
      } else {
        this.entries = [];
        this.lastUnlockedAt = null;
      }
    } finally {
      zeroBuffer(deviceKey);
      zeroBuffer(oldKey);
      zeroBuffer(newKey);
      zeroBuffer(newSalt);
    }

    return this.getStatus();
  }

  lock(): void {
    if (this.keyBuffer) {
      zeroBuffer(this.keyBuffer);
      this.keyBuffer = null;
    }
    if (this.saltBuffer) {
      zeroBuffer(this.saltBuffer);
      this.saltBuffer = null;
    }
    for (const entry of this.entries) {
      entry.password = '';
      entry.notes = '';
      entry.username = '';
    }
    this.entries = [];
    this.lastUnlockedAt = null;
  }

  listEntries(query?: string): VaultEntrySummary[] {
    this.assertUnlocked();
    const normalizedQuery = typeof query === 'string' ? query.trim().toLowerCase() : '';
    const filtered = normalizedQuery
      ? this.entries.filter(
          (entry) =>
            entry.title.toLowerCase().includes(normalizedQuery) ||
            entry.origin.toLowerCase().includes(normalizedQuery) ||
            entry.username.toLowerCase().includes(normalizedQuery),
        )
      : this.entries;

    return filtered
      .map((entry) => ({
        id: entry.id,
        title: entry.title,
        origin: entry.origin,
        username: entry.username,
        hasNotes: Boolean(entry.notes && entry.notes.length > 0),
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      }))
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  }

  getEntry(id: string): VaultEntry | null {
    this.assertUnlocked();
    const found = this.entries.find((entry) => entry.id === id);
    return found ? { ...found } : null;
  }

  saveEntry(input: VaultSaveEntryInput): VaultEntrySummary {
    this.assertUnlocked();
    const origin = normalizeOrigin(input.origin);
    if (!origin) {
      throw new Error('Укажите корректный origin (http:// или https://)');
    }
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) {
      throw new Error('Укажите название записи');
    }
    const username = typeof input.username === 'string' ? input.username.trim() : '';
    if (!username) {
      throw new Error('Укажите логин');
    }
    if (typeof input.password !== 'string' || input.password.length === 0) {
      throw new Error('Укажите пароль');
    }
    const notes =
      typeof input.notes === 'string' && input.notes.trim().length > 0
        ? input.notes.trim()
        : undefined;

    const now = Date.now();
    let saved: VaultEntry;

    if (input.id) {
      const idx = this.entries.findIndex((entry) => entry.id === input.id);
      if (idx === -1) {
        throw new Error('Запись не найдена');
      }
      const existing = this.entries[idx];
      saved = {
        id: existing.id,
        title,
        origin,
        username,
        password: input.password,
        ...(notes ? { notes } : {}),
        createdAt: existing.createdAt,
        updatedAt: now,
      };
      this.entries[idx] = saved;
    } else {
      saved = {
        id: crypto.randomUUID(),
        title,
        origin,
        username,
        password: input.password,
        ...(notes ? { notes } : {}),
        createdAt: now,
        updatedAt: now,
      };
      this.entries.push(saved);
    }

    this.persistCurrentEntries();

    return {
      id: saved.id,
      title: saved.title,
      origin: saved.origin,
      username: saved.username,
      hasNotes: Boolean(saved.notes && saved.notes.length > 0),
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
  }

  importEntries(inputs: VaultImportEntryInput[]): VaultImportResult {
    this.assertUnlocked();
    const result: VaultImportResult = { imported: 0, skippedDuplicate: 0, skippedInvalid: 0 };
    if (!Array.isArray(inputs) || inputs.length === 0) {
      return result;
    }

    const existingKeys = new Set(
      this.entries.map(
        (entry) => `${normalizeOrigin(entry.origin) ?? entry.origin}|${entry.username.trim().toLowerCase()}`,
      ),
    );
    const now = Date.now();

    for (const input of inputs) {
      if (!input || typeof input !== 'object') {
        result.skippedInvalid += 1;
        continue;
      }
      const origin = normalizeOrigin(typeof input.origin === 'string' ? input.origin : '');
      const username = typeof input.username === 'string' ? input.username.trim() : '';
      const password = typeof input.password === 'string' ? input.password : '';
      if (!origin || !username || !password) {
        result.skippedInvalid += 1;
        continue;
      }
      const key = `${origin}|${username.toLowerCase()}`;
      if (existingKeys.has(key)) {
        result.skippedDuplicate += 1;
        continue;
      }
      existingKeys.add(key);

      const titleRaw = typeof input.title === 'string' ? input.title.trim() : '';
      let fallbackTitle = origin;
      try {
        fallbackTitle = new URL(origin).hostname || origin;
      } catch {
        fallbackTitle = origin;
      }
      const notes =
        typeof input.notes === 'string' && input.notes.trim().length > 0
          ? input.notes.trim()
          : undefined;

      this.entries.push({
        id: crypto.randomUUID(),
        title: titleRaw || fallbackTitle,
        origin,
        username,
        password,
        ...(notes ? { notes } : {}),
        createdAt: now,
        updatedAt: now,
      });
      result.imported += 1;
    }

    if (result.imported > 0) {
      this.persistCurrentEntries();
    }
    return result;
  }

  deleteEntry(id: string): boolean {
    this.assertUnlocked();
    const idx = this.entries.findIndex((entry) => entry.id === id);
    if (idx === -1) {
      return false;
    }
    const [removed] = this.entries.splice(idx, 1);
    removed.password = '';
    removed.notes = '';
    removed.username = '';

    this.persistCurrentEntries();
    return true;
  }

  async autofillEntry(id: string, tabs: ITabController): Promise<{ filled: boolean; origin: string }> {
    this.assertUnlocked();
    const entry = this.entries.find((item) => item.id === id);
    if (!entry) {
      throw new Error('Запись сейфа не найдена');
    }

    const activeTab = tabs.getActiveTab();
    if (!activeTab || !activeTab.url) {
      throw new Error('Нет активной веб-вкладки для заполнения');
    }

    if (!isExactOriginMatch(activeTab.url, entry.origin)) {
      throw new Error(
        `Автозаполнение заблокировано: origin вкладки не совпадает с ${entry.origin}`,
      );
    }

    const script = buildAutofillScript(entry.origin, entry.username, entry.password);
    const result = await tabs.executeInActiveTab<{ filled?: boolean; reason?: string }>(script);

    if (!result?.filled) {
      throw new Error(result?.reason ?? 'Подходящая форма входа не найдена на странице');
    }

    return { filled: true, origin: entry.origin };
  }

  private assertUnlocked(): void {
    if (!this.isUnlocked()) {
      throw new Error('Сейф паролей заблокирован');
    }
  }

  private persistCurrentEntries(): void {
    if (!this.keyBuffer || !this.saltBuffer) {
      throw new Error('Сейф паролей заблокирован');
    }
    const container = encryptVaultEntries(
      this.entries,
      this.keyBuffer,
      this.saltBuffer,
      this.deviceBound,
    );
    writeVaultContainerAtomic(this.vaultFilePath, container);
  }

  private getOrCreateDeviceKey(): Buffer {
    if (!this.secrets) {
      throw new Error('Привязка к устройству недоступна: SecretStore не подключён');
    }
    const existing = this.secrets.getSecret(VAULT_DEVICE_KEY_SECRET_NAME);
    if (existing) {
      const buf = Buffer.from(existing, 'base64');
      if (buf.length === DEVICE_KEY_LENGTH_BYTES) {
        return buf;
      }
      zeroBuffer(buf);
      throw new Error('Повреждён ключ устройства сейфа в SecretStore');
    }

    const generated = crypto.randomBytes(DEVICE_KEY_LENGTH_BYTES);
    try {
      this.secrets.setSecret(VAULT_DEVICE_KEY_SECRET_NAME, generated.toString('base64'));
      return generated;
    } catch (err) {
      zeroBuffer(generated);
      throw err;
    }
  }

  private loadExistingDeviceKey(): Buffer {
    if (!this.secrets) {
      throw new Error('Невозможно открыть привязанный к устройству сейф без SecretStore');
    }
    const raw = this.secrets.getSecret(VAULT_DEVICE_KEY_SECRET_NAME);
    if (!raw) {
      throw new Error('Ключ устройства для этого сейфа не найден в Windows DPAPI');
    }
    const buf = Buffer.from(raw, 'base64');
    if (buf.length !== DEVICE_KEY_LENGTH_BYTES) {
      zeroBuffer(buf);
      throw new Error('Некорректная длина ключа устройства в SecretStore');
    }
    return buf;
  }
}

function buildAutofillScript(expectedOrigin: string, username: string, password: string): string {
  const originJson = JSON.stringify(expectedOrigin);
  const userJson = JSON.stringify(username);
  const passJson = JSON.stringify(password);

  return `(() => {
    const expectedOrigin = ${originJson};
    if (window.location.origin !== expectedOrigin) {
      return { filled: false, reason: 'Несовпадение origin внутри страницы' };
    }
    const isVisible = (el) => {
      if (!el || el.disabled || el.readOnly) return false;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const setNativeValue = (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) {
        setter.call(input, value);
      } else {
        input.value = value;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const passwordInputs = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVisible);
    if (passwordInputs.length === 0) {
      return { filled: false, reason: 'Видимое поле пароля не найдено' };
    }

    const passwordField = passwordInputs[0];
    const scope = passwordField.form || document;
    const candidateUsers = Array.from(
      scope.querySelectorAll('input[type="email"], input[type="text"], input[type="tel"], input:not([type])'),
    ).filter(isVisible);

    let usernameField = null;
    for (const candidate of candidateUsers) {
      const pos = candidate.compareDocumentPosition(passwordField);
      if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
        usernameField = candidate;
      }
    }
    if (!usernameField && candidateUsers.length > 0) {
      usernameField = candidateUsers[0];
    }

    if (usernameField) {
      setNativeValue(usernameField, ${userJson});
    }
    setNativeValue(passwordField, ${passJson});
    passwordField.focus();
    return { filled: true };
  })()`;
}

export function createPasswordVaultModule(deps: PasswordVaultModuleDeps): IOasisModule {
  let service: VaultService | null = null;
  let active = false;
  let moduleCtx: OasisModuleContext | null = null;

  const pushStatus = (): void => {
    if (!moduleCtx || !service) {
      return;
    }
    const tabUrl = deps.tabs.getActiveTab()?.url ?? null;
    moduleCtx.notifyUi(OASIS_IPC.vault.getStatus, service.getStatus(tabUrl));
  };

  return {
    id: 'password-vault',
    title: 'Сейф паролей Оазиса',
    description:
      'Изолированный контейнер vault.oasis.enc (scrypt + AES-256-GCM) с затиранием ключей и ручной подстановкой по точному origin.',
    defaultEnabled: true,

    async activate(ctx: OasisModuleContext): Promise<void> {
      const vaultFilePath = path.join(ctx.getUserDataPath(), VAULT_FILENAME);

      service = new VaultService({
        vaultFilePath,
        secrets: deps.secrets,
      });
      deps.onService?.(service);
      moduleCtx = ctx;
      active = true;

      const getActiveUrl = (): string | null => deps.tabs.getActiveTab()?.url ?? null;

      ctx.registerIpcHandle(OASIS_IPC.vault.getStatus, () => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        return service.getStatus(getActiveUrl());
      });

      ctx.registerIpcHandle(
        OASIS_IPC.vault.setup,
        (payload: { masterPassword: string; deviceBound?: boolean }) => {
          if (!service) {
            throw new Error('Модуль сейфа отключён');
          }
          const status = service.setup(payload?.masterPassword ?? '', {
            deviceBound: payload?.deviceBound,
          });
          return { ...status, activeTabOrigin: normalizeOrigin(getActiveUrl() ?? '') };
        },
      );

      ctx.registerIpcHandle(
        OASIS_IPC.vault.unlock,
        (payload: { masterPassword: string } | string) => {
          if (!service) {
            throw new Error('Модуль сейфа отключён');
          }
          const password = typeof payload === 'string' ? payload : (payload?.masterPassword ?? '');
          const status = service.unlock(password);
          return { ...status, activeTabOrigin: normalizeOrigin(getActiveUrl() ?? '') };
        },
      );

      ctx.registerIpcHandle(OASIS_IPC.vault.lock, () => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        service.lock();
        deps.tabs.broadcastToTabs(CLEAR_HINTS_CHANNEL);
        const status = service.getStatus(getActiveUrl());
        pushStatus();
        return status;
      });

      ctx.registerIpcHandle(OASIS_IPC.vault.list, (query?: string) => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        return service.listEntries(query);
      });

      ctx.registerIpcHandle(OASIS_IPC.vault.get, (id: string) => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        return service.getEntry(id);
      });

      ctx.registerIpcHandle(OASIS_IPC.vault.save, (input: VaultSaveEntryInput) => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        const saved = service.saveEntry(input);
        pushStatus();
        return saved;
      });

      ctx.registerIpcHandle(OASIS_IPC.vault.delete, (id: string) => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        const deleted = service.deleteEntry(id);
        pushStatus();
        return { deleted };
      });

      ctx.registerIpcHandle(
        OASIS_IPC.vault.generatePassword,
        (options?: PasswordGeneratorOptions) => generateStrongPassword(options),
      );

      ctx.registerIpcHandle(OASIS_IPC.vault.autofill, async (id: string) => {
        if (!service) {
          throw new Error('Модуль сейфа отключён');
        }
        return service.autofillEntry(id, deps.tabs);
      });

      ctx.registerIpcHandle(
        OASIS_IPC.vault.changeMasterPassword,
        (payload: { currentPassword?: string; newPassword?: string }) => {
          if (!service) {
            throw new Error('Модуль сейфа отключён');
          }
          const currentPassword =
            typeof payload?.currentPassword === 'string' ? payload.currentPassword : '';
          const newPassword = typeof payload?.newPassword === 'string' ? payload.newPassword : '';
          const status = service.changeMasterPassword(currentPassword, newPassword);
          pushStatus();
          return { ...status, activeTabOrigin: normalizeOrigin(getActiveUrl() ?? '') };
        },
      );

      ctx.registerDisposable({
        dispose(): void {
          if (service) {
            service.lock();
          }
          deps.tabs.broadcastToTabs(CLEAR_HINTS_CHANNEL);
        },
      });
    },

    async deactivate(): Promise<void> {
      if (service) {
        service.lock();
      }
      deps.tabs.broadcastToTabs(CLEAR_HINTS_CHANNEL);
      deps.onService?.(null);
      service = null;
      moduleCtx = null;
      active = false;
    },

    getStatus(): ModuleStatus {
      const unlocked = service?.isUnlocked() ?? false;
      const summary = !active
        ? 'Сейф выгружен, ключи затёрты'
        : unlocked
          ? 'Разблокирован (AES-256-GCM)'
          : service?.exists()
            ? 'Заблокирован (ключи в ОЗУ отсутствуют)'
            : 'Ожидает создания vault.oasis.enc';

      return {
        id: 'password-vault',
        enabled: active,
        active,
        summary,
      };
    },
  };
}

export {
  decryptVaultContainer,
  decryptVaultFile,
  deriveVaultKey,
  encryptVaultEntries,
  encryptVaultFile,
  generateSalt,
  generateStrongPassword,
  isExactOriginMatch,
  normalizeOrigin,
  readVaultContainer,
  writeVaultContainerAtomic,
  zeroBuffer,
} from './vault-crypto.ts';
export type {
  PasswordGeneratorOptions,
  VaultEntry,
  VaultFileContainer,
  VaultPayload,
} from './vault-crypto.ts';
