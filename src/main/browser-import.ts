import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { VaultService } from '../modules/password-vault/index.ts';
import type { SettingsStore } from './storage.ts';
import { dpapiUnprotect } from './dpapi.ts';

export interface BrowserLocation {
  id: string;
  name: string;
  userDataDir: string;
}

export type PasswordFormat = 'none' | 'v10' | 'v20' | 'mixed' | 'legacy' | 'unknown';

export interface ImportProfileInfo {
  id: string;
  browserId: string;
  browserName: string;
  profileName: string;
  profilePath: string;
  hasBookmarks: boolean;
  hasHistory: boolean;
  hasPasswords: boolean;
  bookmarksCount: number;
  historyCount: number;
  passwordCount: number;
  appBoundCount: number;
  passwordFormat: PasswordFormat;
  passwordsImportable: boolean;
}

export interface ImportKinds {
  passwords?: boolean;
  bookmarks?: boolean;
  history?: boolean;
}

export interface ImportResult {
  canceled?: boolean;
  bookmarksAdded: number;
  bookmarksSkipped: number;
  historyAdded: number;
  historySkipped: number;
  passwordsImported: number;
  passwordsSkippedDuplicate: number;
  passwordsSkippedInvalid: number;
  passwordsAppBound: number;
  passwordsFailed: number;
}

export interface BookmarkImportItem {
  url: string;
  title: string;
}

export interface HistoryImportItem {
  url: string;
  title: string;
  visitedAt: number;
}

export interface CsvPasswordEntry {
  origin: string;
  title: string;
  username: string;
  password: string;
}

export interface BrowserImportDeps {
  settingsStore: SettingsStore;
  getVault: () => VaultService | null;
  dpapi?: (blob: Buffer) => Promise<Buffer>;
  locations?: () => BrowserLocation[];
}

const CHROMIUM_MARKERS = ['Bookmarks', 'History', 'Login Data'];
const MAX_HISTORY_IMPORT = 5000;
const MAX_CSV_BYTES = 10 * 1024 * 1024;

export function getBrowserLocations(env: NodeJS.ProcessEnv = process.env): BrowserLocation[] {
  const local = env.LOCALAPPDATA ?? '';
  const roaming = env.APPDATA ?? '';
  const list: BrowserLocation[] = [];
  const push = (id: string, name: string, dir: string): void => {
    if (dir) {
      list.push({ id, name, userDataDir: dir });
    }
  };
  push('edge', 'Microsoft Edge', path.join(local, 'Microsoft', 'Edge', 'User Data'));
  push('chrome', 'Google Chrome', path.join(local, 'Google', 'Chrome', 'User Data'));
  push('yandex', 'Яндекс Браузер', path.join(local, 'Yandex', 'YandexBrowser', 'User Data'));
  push('brave', 'Brave', path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data'));
  push('vivaldi', 'Vivaldi', path.join(local, 'Vivaldi', 'User Data'));
  push('chromium', 'Chromium', path.join(local, 'Chromium', 'User Data'));
  push('opera', 'Opera', path.join(roaming, 'Opera Software', 'Opera Stable'));
  push('opera-gx', 'Opera GX', path.join(roaming, 'Opera Software', 'Opera GX Stable'));
  return list;
}

export interface DetectedProfile {
  location: BrowserLocation;
  profileName: string;
  profilePath: string;
  profileId: string;
}

export function listChromiumProfiles(locations: BrowserLocation[]): DetectedProfile[] {
  const result: DetectedProfile[] = [];
  for (const loc of locations) {
    try {
      if (!loc.userDataDir || !fs.existsSync(loc.userDataDir)) {
        continue;
      }
      const hasDirectMarkers = CHROMIUM_MARKERS.some((file) =>
        fs.existsSync(path.join(loc.userDataDir, file)),
      );
      if (hasDirectMarkers) {
        result.push({
          location: loc,
          profileName: 'Основной',
          profilePath: loc.userDataDir,
          profileId: `${loc.id}:root`,
        });
        continue;
      }
      const entries = fs.readdirSync(loc.userDataDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }
        const isCandidate = entry.name === 'Default' || /^Profile \d+$/i.test(entry.name);
        if (!isCandidate) {
          continue;
        }
        const profilePath = path.join(loc.userDataDir, entry.name);
        if (!CHROMIUM_MARKERS.some((file) => fs.existsSync(path.join(profilePath, file)))) {
          continue;
        }
        result.push({
          location: loc,
          profileName: entry.name === 'Default' ? 'Основной' : entry.name,
          profilePath,
          profileId: `${loc.id}:${entry.name}`,
        });
      }
    } catch {
      // Недоступный каталог браузера пропускаем.
    }
  }
  return result;
}

function withTempCopy<T>(srcPath: string, fn: (copyPath: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-import-'));
  const copyPath = path.join(dir, path.basename(srcPath));
  try {
    fs.copyFileSync(srcPath, copyPath);
    // WAL-файл может содержать свежие незакоммиченные страницы; копируем, если есть.
    const walPath = `${srcPath}-wal`;
    if (fs.existsSync(walPath)) {
      try {
        fs.copyFileSync(walPath, `${copyPath}-wal`);
      } catch {
        // Игнорируем: копия без WAL тоже читаема.
      }
    }
    return fn(copyPath);
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Игнорируем ошибку уборки временного каталога.
    }
  }
}

function openSqliteCopy<T>(dbPath: string, fn: (db: DatabaseSync) => T): T {
  return withTempCopy(dbPath, (copyPath) => {
    const db = new DatabaseSync(copyPath, { readOnly: true });
    try {
      return fn(db);
    } finally {
      db.close();
    }
  });
}

function collectBookmarkNodes(node: unknown, out: BookmarkImportItem[], depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 24) {
    return;
  }
  const record = node as {
    type?: unknown;
    url?: unknown;
    title?: unknown;
    name?: unknown;
    children?: unknown;
  };
  if (record.type === 'url' && typeof record.url === 'string') {
    const url = record.url.trim();
    if (/^https?:\/\//i.test(url)) {
      const rawTitle =
        typeof record.name === 'string' && record.name.trim()
          ? record.name.trim()
          : typeof record.title === 'string'
            ? record.title.trim()
            : '';
      out.push({ url, title: rawTitle || url });
    }
    return;
  }
  if (Array.isArray(record.children)) {
    for (const child of record.children) {
      collectBookmarkNodes(child, out, depth + 1);
    }
  }
}

export function parseChromiumBookmarks(raw: string): BookmarkImportItem[] {
  const parsed = JSON.parse(raw) as { roots?: Record<string, unknown> };
  const out: BookmarkImportItem[] = [];
  if (!parsed || typeof parsed !== 'object' || !parsed.roots) {
    return out;
  }
  for (const root of Object.values(parsed.roots)) {
    collectBookmarkNodes(root, out);
  }
  return out;
}

function readBookmarksCount(profilePath: string): { count: number; hasFile: boolean } {
  const file = path.join(profilePath, 'Bookmarks');
  if (!fs.existsSync(file)) {
    return { count: 0, hasFile: false };
  }
  try {
    return { count: parseChromiumBookmarks(fs.readFileSync(file, 'utf8')).length, hasFile: true };
  } catch {
    return { count: 0, hasFile: true };
  }
}

export function webkitMicrosToMs(value: unknown): number {
  let ms: number;
  try {
    if (typeof value === 'bigint') {
      ms = Number(value / 1000n) - 11644473600000;
    } else if (typeof value === 'number') {
      ms = Math.floor(value / 1000) - 11644473600000;
    } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
      ms = Number(BigInt(value.trim()) / 1000n) - 11644473600000;
    } else {
      return Date.now();
    }
  } catch {
    return Date.now();
  }
  if (!Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 24 * 60 * 60 * 1000) {
    return Date.now();
  }
  return ms;
}

function readHistoryCount(profilePath: string): { count: number; hasFile: boolean } {
  const file = path.join(profilePath, 'History');
  if (!fs.existsSync(file)) {
    return { count: 0, hasFile: false };
  }
  try {
    const count = openSqliteCopy(file, (db) => {
      const row = db.prepare('SELECT COUNT(*) AS c FROM urls').get() as { c?: number } | undefined;
      return Number(row?.c ?? 0);
    });
    return { count, hasFile: true };
  } catch {
    return { count: 0, hasFile: true };
  }
}

export function readHistoryEntries(profilePath: string, limit = MAX_HISTORY_IMPORT): HistoryImportItem[] {
  const file = path.join(profilePath, 'History');
  if (!fs.existsSync(file)) {
    return [];
  }
  return openSqliteCopy(file, (db) => {
    const rows = db
      .prepare(
        // last_visit_time — 64-битные микросекунды WebKit; CAST в TEXT избегает RangeError в node:sqlite.
        "SELECT url, title, CAST(last_visit_time AS TEXT) AS last_visit_time FROM urls WHERE url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT ?",
      )
      .all(limit) as Array<{ url?: unknown; title?: unknown; last_visit_time?: unknown }>;
    const out: HistoryImportItem[] = [];
    for (const row of rows) {
      if (typeof row.url !== 'string') {
        continue;
      }
      const url = row.url.trim();
      if (!/^https?:\/\//i.test(url)) {
        continue;
      }
      out.push({
        url,
        title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : url,
        visitedAt: webkitMicrosToMs(row.last_visit_time),
      });
    }
    return out;
  });
}

interface RawLoginRow {
  origin_url?: unknown;
  username_value?: unknown;
  password_value?: unknown;
}

function readRawLogins(profilePath: string): { rows: RawLoginRow[]; hasFile: boolean } {
  const file = path.join(profilePath, 'Login Data');
  if (!fs.existsSync(file)) {
    return { rows: [], hasFile: false };
  }
  try {
    const rows = openSqliteCopy(file, (db) => {
      const list = db
        .prepare('SELECT origin_url, username_value, password_value FROM logins')
        .all() as RawLoginRow[];
      return list;
    });
    return { rows, hasFile: true };
  } catch {
    return { rows: [], hasFile: true };
  }
}

function classifyBlob(blob: Buffer): 'v10' | 'v20' | 'legacy' | 'unknown' {
  if (blob.length >= 3) {
    const prefix = blob.subarray(0, 3).toString('ascii');
    if (prefix === 'v10' || prefix === 'v11') {
      return 'v10';
    }
    if (prefix === 'v20') {
      return 'v20';
    }
  }
  if (blob.length > 0) {
    return 'legacy';
  }
  return 'unknown';
}

function readLoginStats(profilePath: string, userDataDir: string): {
  count: number;
  appBound: number;
  format: PasswordFormat;
  passwordCount: number;
} {
  const { rows } = readRawLogins(profilePath);
  let count = 0;
  let v10 = 0;
  let v20 = 0;
  let legacy = 0;
  for (const row of rows) {
    if (row.password_value == null) {
      continue;
    }
    const blob = Buffer.from(row.password_value as Uint8Array);
    const kind = classifyBlob(blob);
    if (kind === 'unknown') {
      continue;
    }
    count += 1;
    if (kind === 'v10') {
      v10 += 1;
    } else if (kind === 'v20') {
      v20 += 1;
    } else {
      legacy += 1;
    }
  }
  let format: PasswordFormat = 'none';
  if (count > 0) {
    if (v20 > 0 && v10 + legacy > 0) {
      format = 'mixed';
    } else if (v20 > 0) {
      format = 'v20';
    } else if (v10 > 0) {
      format = 'v10';
    } else if (legacy > 0) {
      format = 'legacy';
    } else {
      format = 'unknown';
    }
  }
  // Наличие Local State с ключом проверяем только для расшифровываемых форматов.
  const hasLocalState = fs.existsSync(path.join(userDataDir, 'Local State'));
  return {
    count,
    appBound: v20,
    format,
    passwordCount: hasLocalState ? count : 0,
  };
}

export function decryptAesGcmPayload(blob: Buffer, key: Buffer): string | null {
  if (blob.length < 3 + 12 + 16 || key.length !== 32) {
    return null;
  }
  const nonce = blob.subarray(3, 15);
  const tag = blob.subarray(blob.length - 16);
  const ciphertext = blob.subarray(15, blob.length - 16);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Достаёт мастер-ключ Chromium из Local State (os_crypt.encrypted_key):
 * base64 -> отбросить префикс "DPAPI" -> DPAPI Unprotect(CurrentUser).
 */
export async function readChromiumMasterKey(
  userDataDir: string,
  dpapi: (blob: Buffer) => Promise<Buffer> = dpapiUnprotect,
): Promise<Buffer | null> {
  try {
    const localStatePath = path.join(userDataDir, 'Local State');
    if (!fs.existsSync(localStatePath)) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(localStatePath, 'utf8')) as {
      os_crypt?: { encrypted_key?: unknown };
    };
    const encoded = parsed?.os_crypt?.encrypted_key;
    if (typeof encoded !== 'string' || !encoded) {
      return null;
    }
    const raw = Buffer.from(encoded, 'base64');
    const blob = raw.subarray(0, 5).toString('ascii') === 'DPAPI' ? raw.subarray(5) : raw;
    const key = await dpapi(blob);
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

export interface DecryptedLoginsResult {
  entries: CsvPasswordEntry[];
  appBoundSkipped: number;
  failed: number;
}

export async function decryptProfileLogins(
  profilePath: string,
  userDataDir: string,
  dpapi: (blob: Buffer) => Promise<Buffer> = dpapiUnprotect,
): Promise<DecryptedLoginsResult> {
  const { rows } = readRawLogins(profilePath);
  const result: DecryptedLoginsResult = { entries: [], appBoundSkipped: 0, failed: 0 };
  if (rows.length === 0) {
    return result;
  }
  const needsLegacyKey = rows.some((row) => {
    if (row.password_value == null) {
      return false;
    }
    const kind = classifyBlob(Buffer.from(row.password_value as Uint8Array));
    return kind === 'v10';
  });
  const masterKey = needsLegacyKey ? await readChromiumMasterKey(userDataDir, dpapi) : null;

  for (const row of rows) {
    if (row.password_value == null) {
      continue;
    }
    const origin = typeof row.origin_url === 'string' ? row.origin_url.trim() : '';
    const username = typeof row.username_value === 'string' ? row.username_value : '';
    const blob = Buffer.from(row.password_value as Uint8Array);
    const kind = classifyBlob(blob);
    if (kind === 'v20') {
      result.appBoundSkipped += 1;
      continue;
    }
    if (!origin || !username) {
      result.failed += 1;
      continue;
    }
    let password: string | null = null;
    if (kind === 'v10') {
      password = masterKey ? decryptAesGcmPayload(blob, masterKey) : null;
    } else if (kind === 'legacy') {
      try {
        const plain = await dpapi(blob);
        password = plain.toString('utf8');
      } catch {
        password = null;
      }
    }
    if (!password) {
      result.failed += 1;
      continue;
    }
    result.entries.push({
      origin,
      title: titleFromOrigin(origin),
      username,
      password,
    });
  }
  return result;
}

function titleFromOrigin(origin: string): string {
  try {
    return new URL(origin).hostname || origin;
  } catch {
    return origin;
  }
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

export function parseCsvPasswords(text: string): CsvPasswordEntry[] {
  const rows = parseCsv(text);
  if (rows.length < 2) {
    return [];
  }
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const find = (names: string[]): number => header.findIndex((h) => names.includes(h));
  const urlIdx = find(['url', 'origin', 'website', 'site', 'login_uri', 'web site', 'адрес', 'сайт']);
  const userIdx = find(['username', 'login', 'login_username', 'user', 'email', 'логин', 'имя пользователя']);
  const passIdx = find(['password', 'pass', 'пароль']);
  const nameIdx = find(['name', 'title', 'название', 'account', 'заголовок']);
  if (urlIdx < 0 || userIdx < 0 || passIdx < 0) {
    throw new Error('CSV должен содержать колонки url, username и password');
  }
  const entries: CsvPasswordEntry[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const url = (row[urlIdx] ?? '').trim();
    const username = row[userIdx] ?? '';
    const password = row[passIdx] ?? '';
    if (!url || !username || !password) {
      continue;
    }
    if (!/^https?:\/\//i.test(url)) {
      continue;
    }
    const title = nameIdx >= 0 ? (row[nameIdx] ?? '').trim() : '';
    entries.push({
      origin: url,
      username,
      password,
      title: title || titleFromOrigin(url),
    });
  }
  return entries;
}

export class BrowserImportService {
  private readonly settingsStore: SettingsStore;
  private readonly getVault: () => VaultService | null;
  private readonly dpapi: (blob: Buffer) => Promise<Buffer>;
  private readonly locations: () => BrowserLocation[];

  constructor(deps: BrowserImportDeps) {
    this.settingsStore = deps.settingsStore;
    this.getVault = deps.getVault;
    this.dpapi = deps.dpapi ?? dpapiUnprotect;
    this.locations = deps.locations ?? (() => getBrowserLocations());
  }

  async scan(): Promise<ImportProfileInfo[]> {
    const profiles = listChromiumProfiles(this.locations());
    const infos: ImportProfileInfo[] = [];
    for (const profile of profiles) {
      const bookmarks = readBookmarksCount(profile.profilePath);
      const history = readHistoryCount(profile.profilePath);
      const logins = readLoginStats(profile.profilePath, profile.location.userDataDir);
      infos.push({
        id: profile.profileId,
        browserId: profile.location.id,
        browserName: profile.location.name,
        profileName: profile.profileName,
        profilePath: profile.profilePath,
        hasBookmarks: bookmarks.hasFile,
        hasHistory: history.hasFile,
        hasPasswords: logins.count > 0,
        bookmarksCount: bookmarks.count,
        historyCount: history.count,
        passwordCount: logins.passwordCount,
        appBoundCount: logins.appBound,
        passwordFormat: logins.format,
        passwordsImportable: logins.passwordCount > 0 && logins.appBound === 0,
      });
    }
    return infos;
  }

  async importProfile(profileId: string, kinds: ImportKinds): Promise<ImportResult> {
    const profile = listChromiumProfiles(this.locations()).find((p) => p.profileId === profileId);
    if (!profile) {
      throw new Error('Профиль браузера не найден');
    }

    const result: ImportResult = {
      bookmarksAdded: 0,
      bookmarksSkipped: 0,
      historyAdded: 0,
      historySkipped: 0,
      passwordsImported: 0,
      passwordsSkippedDuplicate: 0,
      passwordsSkippedInvalid: 0,
      passwordsAppBound: 0,
      passwordsFailed: 0,
    };

    if (kinds.bookmarks) {
      const bookmarksFile = path.join(profile.profilePath, 'Bookmarks');
      if (fs.existsSync(bookmarksFile)) {
        try {
          const items = parseChromiumBookmarks(fs.readFileSync(bookmarksFile, 'utf8'));
          const res = this.settingsStore.importBookmarks(items);
          result.bookmarksAdded = res.added;
          result.bookmarksSkipped = res.skipped;
        } catch {
          // Повреждённый Bookmarks не валит весь импорт.
        }
      }
    }

    if (kinds.history) {
      const items = readHistoryEntries(profile.profilePath);
      const res = this.settingsStore.importHistory(items);
      result.historyAdded = res.added;
      result.historySkipped = res.skipped;
    }

    if (kinds.passwords) {
      const vault = this.getVault();
      if (!vault) {
        throw new Error('Модуль сейфа отключён');
      }
      if (!vault.isUnlocked()) {
        throw new Error('Сейф паролей заблокирован — разблокируйте его в боковой панели «Сейф»');
      }
      const decrypted = await decryptProfileLogins(
        profile.profilePath,
        profile.location.userDataDir,
        this.dpapi,
      );
      result.passwordsAppBound = decrypted.appBoundSkipped;
      result.passwordsFailed = decrypted.failed;
      if (decrypted.entries.length > 0) {
        const res = vault.importEntries(decrypted.entries);
        result.passwordsImported = res.imported;
        result.passwordsSkippedDuplicate = res.skippedDuplicate;
        result.passwordsSkippedInvalid = res.skippedInvalid;
      }
    }

    return result;
  }

  async importCsvFile(filePath: string): Promise<ImportResult> {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_CSV_BYTES) {
      throw new Error('CSV-файл слишком большой или недоступен');
    }
    const text = fs.readFileSync(filePath, 'utf8');
    const entries = parseCsvPasswords(text);
    const vault = this.getVault();
    if (!vault) {
      throw new Error('Модуль сейфа отключён');
    }
    if (!vault.isUnlocked()) {
      throw new Error('Сейф паролей заблокирован — разблокируйте его в боковой панели «Сейф»');
    }
    const res = vault.importEntries(entries);
    return {
      bookmarksAdded: 0,
      bookmarksSkipped: 0,
      historyAdded: 0,
      historySkipped: 0,
      passwordsImported: res.imported,
      passwordsSkippedDuplicate: res.skippedDuplicate,
      passwordsSkippedInvalid: res.skippedInvalid,
      passwordsAppBound: 0,
      passwordsFailed: 0,
    };
  }
}
