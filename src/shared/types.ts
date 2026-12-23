import type { OasisModuleId } from './module-contract.ts';

export type OasisThemeId =
  | 'sage'
  | 'sand'
  | 'sky'
  | 'night'
  | 'forest'
  | 'gx-crimson'
  | 'gx-cyber'
  | 'gx-cyan'
  | 'gx-emerald'
  | 'gx-amber'
  | 'gx-sakura';

export type SearchEngineId = 'yandex' | 'google' | 'duckduckgo' | 'bing';

export type FontFamilyId = 'system' | 'segoe' | 'georgia' | 'mono';

export interface AppearanceSettings {
  fontFamily: FontFamilyId;
  /** Базовый размер шрифта и элементов интерфейса в px (14–20). */
  fontSize: number;
  reduceMotion: boolean;
}

export const FONT_FAMILY_IDS: FontFamilyId[] = ['system', 'segoe', 'georgia', 'mono'];

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  fontFamily: 'system',
  fontSize: 16,
  reduceMotion: false,
};

export interface TabState {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  pinned: boolean;
  active: boolean;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  audible?: boolean;
  muted?: boolean;
  suspended?: boolean;
}

export interface TabloTile {
  id: string;
  title: string;
  url: string;
  color?: string;
  iconText?: string;
}

export interface VpnStatusState {
  vpnActive: boolean;
  activeAdapter?: string;
  adapterKind?: 'wintun' | 'wireguard' | 'tap' | 'proxy' | 'other';
  ignoredLanAdapters: string[];
  bypassPaused: boolean;
  checkedAt: number;
}

export interface OasisSettings {
  theme: OasisThemeId;
  customAccentColor: string;
  showQuickRail: boolean;
  searchEngine: SearchEngineId;
  tabloTiles: TabloTile[];
  enabledModules: Record<OasisModuleId, boolean>;
  lanExclusions: string[];
  focusDimLevel: number;
  adblockWhitelist: string[];
  appearance: AppearanceSettings;
}

export const DEFAULT_OASIS_SETTINGS: OasisSettings = {
  theme: 'sage',
  customAccentColor: '',
  showQuickRail: true,
  searchEngine: 'yandex',
  tabloTiles: [
    { id: 'yandex', title: 'Яндекс', url: 'https://ya.ru', color: '#4d7a64', iconText: 'Я' },
    { id: 'gosuslugi', title: 'Госуслуги', url: 'https://www.gosuslugi.ru', color: '#3b6ea5', iconText: 'Г' },
    { id: 'vk', title: 'ВК', url: 'https://vk.com', color: '#4a76a8', iconText: 'ВК' },
    { id: 'telegram', title: 'Telegram', url: 'https://web.telegram.org', color: '#3888b8', iconText: 'TG' },
    { id: 'youtube', title: 'YouTube', url: 'https://www.youtube.com', color: '#a84f4f', iconText: 'YT' },
    { id: 'rutube', title: 'RuTube', url: 'https://rutube.ru', color: '#4f5d75', iconText: 'RT' },
  ],
  enabledModules: {
    translator: true,
    'ai-agents': true,
    bypass: true,
    'ru-certs': true,
    'password-vault': true,
    'game-mode': false,
    'focus-mode': false,
    adblock: true,
  },
  lanExclusions: ['Radmin VPN', 'Hamachi', 'ZeroTier'],
  focusDimLevel: 0,
  adblockWhitelist: [],
  appearance: DEFAULT_APPEARANCE_SETTINGS,
};
