import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BookmarkItem,
  DownloadItemState,
  HistoryEntry,
} from '../shared/host-contracts.ts';
import type { OasisModuleId } from '../shared/module-contract.ts';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_OASIS_SETTINGS,
  FONT_FAMILY_IDS,
} from '../shared/types.ts';
import type {
  AppearanceSettings,
  FontFamilyId,
  OasisSettings,
  OasisThemeId,
  TabloTile,
} from '../shared/types.ts';

const MAX_HISTORY_ENTRIES = 500;
const MAX_DOWNLOAD_ENTRIES = 200;

interface PersistedData extends OasisSettings {
  bookmarks: BookmarkItem[];
  history: HistoryEntry[];
  downloads: DownloadItemState[];
  moduleSettings: Record<string, unknown>;
}

const CORE_SETTING_KEYS = new Set([
  'theme',
  'customAccentColor',
  'showQuickRail',
  'searchEngine',
  'tabloTiles',
  'enabledModules',
  'lanExclusions',
  'focusDimLevel',
  'adblockWhitelist',
  'appearance',
]);

const RESERVED_PERSISTED_KEYS = new Set([
  ...CORE_SETTING_KEYS,
  'bookmarks',
  'history',
  'downloads',
  'moduleSettings',
]);

function cloneDefaultSettings(): OasisSettings {
  return {
    theme: DEFAULT_OASIS_SETTINGS.theme,
    customAccentColor: DEFAULT_OASIS_SETTINGS.customAccentColor,
    showQuickRail: DEFAULT_OASIS_SETTINGS.showQuickRail,
    searchEngine: DEFAULT_OASIS_SETTINGS.searchEngine,
    tabloTiles: DEFAULT_OASIS_SETTINGS.tabloTiles.map((tile) => ({ ...tile })),
    enabledModules: { ...DEFAULT_OASIS_SETTINGS.enabledModules },
    lanExclusions: [...DEFAULT_OASIS_SETTINGS.lanExclusions],
    focusDimLevel: DEFAULT_OASIS_SETTINGS.focusDimLevel,
    adblockWhitelist: [...DEFAULT_OASIS_SETTINGS.adblockWhitelist],
    appearance: { ...DEFAULT_OASIS_SETTINGS.appearance },
  };
}

const VALID_FONT_FAMILIES = new Set<string>(FONT_FAMILY_IDS);

export function sanitizeAppearance(raw: unknown): AppearanceSettings {
  const base: AppearanceSettings = { ...DEFAULT_APPEARANCE_SETTINGS };
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const value = raw as Partial<AppearanceSettings>;

  if (typeof value.fontFamily === 'string' && VALID_FONT_FAMILIES.has(value.fontFamily)) {
    base.fontFamily = value.fontFamily as FontFamilyId;
  }

  const rawSize =
    typeof value.fontSize === 'number'
      ? value.fontSize
      : typeof value.fontSize === 'string'
        ? Number(value.fontSize)
        : Number.NaN;
  if (Number.isFinite(rawSize)) {
    base.fontSize = Math.max(14, Math.min(20, Math.round(rawSize)));
  }

  if (typeof value.reduceMotion === 'boolean') {
    base.reduceMotion = value.reduceMotion;
  }

  return base;
}

function writeFileAtomic(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8' });
  fs.renameSync(tmpPath, filePath);
}

const KNOWN_MODULE_IDS: OasisModuleId[] = [
  'translator',
  'ai-agents',
  'bypass',
  'ru-certs',
  'password-vault',
  'game-mode',
  'focus-mode',
  'adblock',
];

const VALID_THEMES = new Set<OasisThemeId>([
  'sage',
  'sand',
  'sky',
  'night',
  'forest',
  'gx-crimson',
  'gx-cyber',
  'gx-cyan',
  'gx-emerald',
  'gx-amber',
  'gx-sakura',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeSettings(raw: Partial<OasisSettings>): OasisSettings {
  const base = cloneDefaultSettings();

  if (typeof raw.theme === 'string' && VALID_THEMES.has(raw.theme as OasisThemeId)) {
    base.theme = raw.theme as OasisThemeId;
  }

  if (typeof raw.customAccentColor === 'string') {
    const trimmed = raw.customAccentColor.trim();
    if (trimmed === '' || HEX_COLOR_RE.test(trimmed)) {
      base.customAccentColor = trimmed.toLowerCase();
    }
  }

  if (typeof raw.showQuickRail === 'boolean') {
    base.showQuickRail = raw.showQuickRail;
  }

  if (
    raw.searchEngine === 'yandex' ||
    raw.searchEngine === 'google' ||
    raw.searchEngine === 'duckduckgo' ||
    raw.searchEngine === 'bing'
  ) {
    base.searchEngine = raw.searchEngine;
  }

  if (Array.isArray(raw.tabloTiles)) {
    base.tabloTiles = raw.tabloTiles
      .filter(
        (t): t is TabloTile =>
          Boolean(t) &&
          typeof t.id === 'string' &&
          typeof t.title === 'string' &&
          typeof t.url === 'string',
      )
      .map((t) => ({
        id: t.id,
        title: t.title,
        url: t.url,
        ...(typeof t.color === 'string' ? { color: t.color } : {}),
        ...(typeof t.iconText === 'string' ? { iconText: t.iconText } : {}),
      }));
  }

  if (raw.enabledModules && typeof raw.enabledModules === 'object') {
    for (const id of KNOWN_MODULE_IDS) {
      const value = raw.enabledModules[id];
      if (typeof value === 'boolean') {
        base.enabledModules[id] = value;
      }
    }
  }

  if (Array.isArray(raw.lanExclusions)) {
    base.lanExclusions = raw.lanExclusions
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
  }

  if (typeof raw.focusDimLevel === 'number' && Number.isFinite(raw.focusDimLevel)) {
    base.focusDimLevel = Math.max(0, Math.min(0.6, raw.focusDimLevel));
  }

  if (Array.isArray(raw.adblockWhitelist)) {
    base.adblockWhitelist = raw.adblockWhitelist
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().toLowerCase());
  }

  base.appearance = sanitizeAppearance(raw.appearance);

  return base;
}

export class SettingsStore {
  private readonly filePath: string;
  private data: PersistedData;

  constructor(userDataPath: string) {
    this.filePath = path.join(userDataPath, 'settings.json');
    this.data = this.load();
  }

  private load(): PersistedData {
    const defaults = cloneDefaultSettings();
    const empty: PersistedData = {
      ...defaults,
      bookmarks: [],
      history: [],
      downloads: [],
      moduleSettings: {},
    };

    if (!fs.existsSync(this.filePath)) {
      return empty;
    }

    try {
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const settings = sanitizeSettings(parsed as Partial<OasisSettings>);

      const moduleSettings: Record<string, unknown> = {};
      if (parsed.moduleSettings && typeof parsed.moduleSettings === 'object' && !Array.isArray(parsed.moduleSettings)) {
        Object.assign(moduleSettings, parsed.moduleSettings as Record<string, unknown>);
      }
      for (const [key, value] of Object.entries(parsed)) {
        if (!RESERVED_PERSISTED_KEYS.has(key) && value !== undefined) {
          moduleSettings[key] = value;
        }
      }

      const bookmarks = Array.isArray(parsed.bookmarks)
        ? parsed.bookmarks.filter(
            (b): b is BookmarkItem =>
              Boolean(b) &&
              typeof b.id === 'string' &&
              typeof b.title === 'string' &&
              typeof b.url === 'string' &&
              typeof b.createdAt === 'number',
          )
        : [];

      const history = Array.isArray(parsed.history)
        ? parsed.history
            .filter(
              (h): h is HistoryEntry =>
                Boolean(h) &&
                typeof h.id === 'string' &&
                typeof h.title === 'string' &&
                typeof h.url === 'string' &&
                typeof h.visitedAt === 'number',
            )
            .slice(0, MAX_HISTORY_ENTRIES)
        : [];

      const downloads = Array.isArray(parsed.downloads)
        ? parsed.downloads
            .filter(
              (d): d is DownloadItemState =>
                Boolean(d) &&
                typeof d.id === 'string' &&
                typeof d.filename === 'string' &&
                typeof d.url === 'string',
            )
            .slice(0, MAX_DOWNLOAD_ENTRIES)
        : [];

      return { ...settings, bookmarks, history, downloads, moduleSettings };
    } catch {
      return empty;
    }
  }

  private persist(): void {
    const sanitized = sanitizeSettings(this.data);
    const payload: PersistedData = {
      ...sanitized,
      bookmarks: this.data.bookmarks,
      history: this.data.history.slice(0, MAX_HISTORY_ENTRIES),
      downloads: this.data.downloads.slice(0, MAX_DOWNLOAD_ENTRIES),
      moduleSettings: this.data.moduleSettings,
    };
    writeFileAtomic(this.filePath, JSON.stringify(payload, null, 2));
  }

  getSettings(): OasisSettings {
    return sanitizeSettings(this.data);
  }

  getSetting<T>(key: string, fallback: T): T {
    if (CORE_SETTING_KEYS.has(key)) {
      const settings = this.getSettings() as unknown as Record<string, unknown>;
      if (Object.prototype.hasOwnProperty.call(settings, key) && settings[key] !== undefined) {
        return settings[key] as T;
      }
      return fallback;
    }
    if (
      Object.prototype.hasOwnProperty.call(this.data.moduleSettings, key) &&
      this.data.moduleSettings[key] !== undefined
    ) {
      return this.data.moduleSettings[key] as T;
    }
    return fallback;
  }

  setSetting<T>(key: string, value: T): void {
    if (CORE_SETTING_KEYS.has(key)) {
      const current = this.getSettings() as unknown as Record<string, unknown>;
      current[key] = value;
      const next = sanitizeSettings(current as Partial<OasisSettings>);
      this.data = {
        ...next,
        bookmarks: this.data.bookmarks,
        history: this.data.history,
        downloads: this.data.downloads,
        moduleSettings: this.data.moduleSettings,
      };
      this.persist();
      return;
    }
    this.data.moduleSettings = {
      ...this.data.moduleSettings,
      [key]: value,
    };
    this.persist();
  }

  updateSettings(patch: Partial<OasisSettings>): OasisSettings {
    const current = this.getSettings();
    const merged: Partial<OasisSettings> = {
      ...current,
      ...patch,
      enabledModules: patch.enabledModules
        ? { ...current.enabledModules, ...patch.enabledModules }
        : current.enabledModules,
    };
    const next = sanitizeSettings(merged);
    this.data = {
      ...next,
      bookmarks: this.data.bookmarks,
      history: this.data.history,
      downloads: this.data.downloads,
      moduleSettings: this.data.moduleSettings,
    };
    this.persist();
    return this.getSettings();
  }

  updateTabloTiles(tiles: TabloTile[]): OasisSettings {
    return this.updateSettings({ tabloTiles: tiles });
  }

  getBookmarks(): BookmarkItem[] {
    return this.data.bookmarks.map((item) => ({ ...item }));
  }

  toggleBookmark(input: { url: string; title: string; favicon?: string }): {
    added: boolean;
    bookmarks: BookmarkItem[];
  } {
    const normalizedUrl = input.url.trim();
    const existingIndex = this.data.bookmarks.findIndex((b) => b.url === normalizedUrl);
    let added = false;

    if (existingIndex >= 0) {
      this.data.bookmarks.splice(existingIndex, 1);
    } else {
      const item: BookmarkItem = {
        id: crypto.randomUUID(),
        title: input.title.trim() || normalizedUrl,
        url: normalizedUrl,
        ...(input.favicon ? { favicon: input.favicon } : {}),
        createdAt: Date.now(),
      };
      this.data.bookmarks.unshift(item);
      added = true;
    }

    this.persist();
    return { added, bookmarks: this.getBookmarks() };
  }

  importBookmarks(items: Array<{ url?: unknown; title?: unknown }>): { added: number; skipped: number } {
    if (!Array.isArray(items) || items.length === 0) {
      return { added: 0, skipped: 0 };
    }
    const existing = new Set(this.data.bookmarks.map((b) => b.url));
    let added = 0;
    let skipped = 0;
    const now = Date.now();
    for (const raw of items) {
      const url = raw && typeof raw.url === 'string' ? raw.url.trim() : '';
      if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
        skipped += 1;
        continue;
      }
      if (existing.has(url)) {
        skipped += 1;
        continue;
      }
      const titleRaw = raw && typeof raw.title === 'string' ? raw.title.trim() : '';
      existing.add(url);
      this.data.bookmarks.push({
        id: crypto.randomUUID(),
        title: (titleRaw || url).slice(0, 300),
        url,
        createdAt: now,
      });
      added += 1;
    }
    if (added > 0) {
      this.persist();
    }
    return { added, skipped };
  }

  importHistory(items: Array<{ url?: unknown; title?: unknown; visitedAt?: unknown }>): {
    added: number;
    skipped: number;
  } {
    if (!Array.isArray(items) || items.length === 0) {
      return { added: 0, skipped: 0 };
    }
    const existingUrls = new Set(this.data.history.map((h) => h.url));
    let skipped = 0;
    const candidates: HistoryEntry[] = [];
    for (const raw of items) {
      const url = raw && typeof raw.url === 'string' ? raw.url.trim() : '';
      if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
        skipped += 1;
        continue;
      }
      if (existingUrls.has(url)) {
        skipped += 1;
        continue;
      }
      existingUrls.add(url);
      const titleRaw = raw && typeof raw.title === 'string' ? raw.title.trim() : '';
      const visited =
        raw && typeof raw.visitedAt === 'number' && Number.isFinite(raw.visitedAt)
          ? raw.visitedAt
          : Date.now();
      candidates.push({
        id: crypto.randomUUID(),
        url,
        title: (titleRaw || url).slice(0, 300),
        visitedAt: visited,
      });
    }
    if (candidates.length === 0) {
      return { added: 0, skipped };
    }
    candidates.sort((a, b) => b.visitedAt - a.visitedAt);
    const merged = [...candidates, ...this.data.history]
      .sort((a, b) => b.visitedAt - a.visitedAt)
      .slice(0, MAX_HISTORY_ENTRIES);
    const keptIds = new Set(merged.map((h) => h.id));
    const added = candidates.filter((c) => keptIds.has(c.id)).length;
    skipped += candidates.length - added;
    this.data.history = merged;
    this.persist();
    return { added, skipped };
  }

  getHistory(): HistoryEntry[] {
    return this.data.history.map((entry) => ({ ...entry }));
  }

  addHistory(entry: { url: string; title: string }): HistoryEntry[] {
    const url = entry.url.trim();
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      return this.getHistory();
    }

    const latest = this.data.history[0];
    const now = Date.now();
    if (latest && latest.url === url && now - latest.visitedAt < 10_000) {
      if (entry.title.trim()) {
        latest.title = entry.title.trim();
        this.persist();
      }
      return this.getHistory();
    }

    this.data.history.unshift({
      id: crypto.randomUUID(),
      url,
      title: entry.title.trim() || url,
      visitedAt: now,
    });

    if (this.data.history.length > MAX_HISTORY_ENTRIES) {
      this.data.history.length = MAX_HISTORY_ENTRIES;
    }

    this.persist();
    return this.getHistory();
  }

  clearHistory(): HistoryEntry[] {
    this.data.history = [];
    this.persist();
    return [];
  }

  getDownloads(): DownloadItemState[] {
    return this.data.downloads.map((item) => ({ ...item }));
  }

  upsertDownload(item: DownloadItemState): DownloadItemState[] {
    const index = this.data.downloads.findIndex((d) => d.id === item.id);
    if (index >= 0) {
      this.data.downloads[index] = { ...item };
    } else {
      this.data.downloads.unshift({ ...item });
    }
    if (this.data.downloads.length > MAX_DOWNLOAD_ENTRIES) {
      this.data.downloads.length = MAX_DOWNLOAD_ENTRIES;
    }
    this.persist();
    return this.getDownloads();
  }
}
