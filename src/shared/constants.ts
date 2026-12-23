import type { OasisThemeId, SearchEngineId } from './types.ts';

export const TABLO_URL = 'oasis://tablo';

export const TOP_CHROME_HEIGHT = 88;
export const FOCUS_STRIP_HEIGHT = 32;
export const SIDEBAR_WIDTH = 388;
export const LEFT_RAIL_WIDTH = 46;

export interface SearchEngineMeta {
  id: SearchEngineId;
  label: string;
  shortLabel: string;
  searchUrlTemplate: string;
  homeUrl: string;
}

export const SEARCH_ENGINES: Record<SearchEngineId, SearchEngineMeta> = {
  yandex: {
    id: 'yandex',
    label: 'Яндекс',
    shortLabel: 'Я',
    searchUrlTemplate: 'https://ya.ru/search/?text=%s',
    homeUrl: 'https://ya.ru',
  },
  google: {
    id: 'google',
    label: 'Google',
    shortLabel: 'G',
    searchUrlTemplate: 'https://www.google.com/search?q=%s',
    homeUrl: 'https://www.google.com',
  },
  duckduckgo: {
    id: 'duckduckgo',
    label: 'DuckDuckGo',
    shortLabel: 'D',
    searchUrlTemplate: 'https://duckduckgo.com/?q=%s',
    homeUrl: 'https://duckduckgo.com',
  },
  bing: {
    id: 'bing',
    label: 'Bing',
    shortLabel: 'B',
    searchUrlTemplate: 'https://www.bing.com/search?q=%s',
    homeUrl: 'https://www.bing.com',
  },
};

export type OasisThemeCategory = 'calm' | 'gx';

export interface OasisThemeMeta {
  id: OasisThemeId;
  category: OasisThemeCategory;
  label: string;
  description: string;
  swatchBg: string;
  swatchAccent: string;
  swatchSurface: string;
}

export const OASIS_THEMES: OasisThemeMeta[] = [
  {
    id: 'sage',
    category: 'calm',
    label: 'Шалфей Оазиса',
    description: 'Спокойная зелень, мягкий дневной свет',
    swatchBg: '#e9efe8',
    swatchSurface: '#f6faf5',
    swatchAccent: '#4b7862',
  },
  {
    id: 'sand',
    category: 'calm',
    label: 'Тёплый песок',
    description: 'Уютные песочные тона без резкого белого',
    swatchBg: '#f2ebe0',
    swatchSurface: '#fbf7f1',
    swatchAccent: '#9b6b43',
  },
  {
    id: 'sky',
    category: 'calm',
    label: 'Чистое небо',
    description: 'Светлая классика в духе Яндекс Браузера',
    swatchBg: '#eef3f9',
    swatchSurface: '#ffffff',
    swatchAccent: '#2b6cff',
  },
  {
    id: 'night',
    category: 'calm',
    label: 'Тихая ночь',
    description: 'Глубокий сине-графитовый для вечера',
    swatchBg: '#12181f',
    swatchSurface: '#1a232d',
    swatchAccent: '#6fa89c',
  },
  {
    id: 'forest',
    category: 'calm',
    label: 'Туманный лес',
    description: 'Приглушённая хвоя и спокойный контраст',
    swatchBg: '#18211d',
    swatchSurface: '#212d27',
    swatchAccent: '#7fb08c',
  },
  {
    id: 'gx-crimson',
    category: 'gx',
    label: 'GX Crimson',
    description: 'Карбон и агрессивный неоновый кармин',
    swatchBg: '#0b0d13',
    swatchSurface: '#141722',
    swatchAccent: '#ff1e4e',
  },
  {
    id: 'gx-cyber',
    category: 'gx',
    label: 'GX Cyber',
    description: 'Киберпанк-фиолет на глубоком тёмном',
    swatchBg: '#0b0d13',
    swatchSurface: '#151424',
    swatchAccent: '#a855f7',
  },
  {
    id: 'gx-cyan',
    category: 'gx',
    label: 'GX Neon Cyan',
    description: 'Холодный неоновый циан и высокая чёткость',
    swatchBg: '#090f14',
    swatchSurface: '#111a24',
    swatchAccent: '#00e5ff',
  },
  {
    id: 'gx-emerald',
    category: 'gx',
    label: 'GX Matrix',
    description: 'Неоновый изумруд в стиле кибер-терминала',
    swatchBg: '#09110e',
    swatchSurface: '#101d18',
    swatchAccent: '#00e676',
  },
  {
    id: 'gx-amber',
    category: 'gx',
    label: 'GX Solar',
    description: 'Тёплый янтарный неон на графите',
    swatchBg: '#100d09',
    swatchSurface: '#1c1610',
    swatchAccent: '#ff9100',
  },
  {
    id: 'gx-sakura',
    category: 'gx',
    label: 'GX Sakura',
    description: 'Яркая сакура и тёмный сатиновый фон',
    swatchBg: '#110c12',
    swatchSurface: '#1c1320',
    swatchAccent: '#ff4d94',
  },
];

export interface AccentColorPreset {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_COLOR_PRESETS: AccentColorPreset[] = [
  { id: 'crimson', label: 'GX Crimson', hex: '#ff1e4e' },
  { id: 'cyber', label: 'GX Cyber', hex: '#a855f7' },
  { id: 'cyan', label: 'Neon Cyan', hex: '#00e5ff' },
  { id: 'emerald', label: 'Matrix', hex: '#00e676' },
  { id: 'amber', label: 'Solar', hex: '#ff9100' },
  { id: 'sakura', label: 'Sakura', hex: '#ff4d94' },
  { id: 'yandex-blue', label: 'Яндекс Синий', hex: '#2b6cff' },
  { id: 'yandex-gold', label: 'Янтарь', hex: '#f59e0b' },
  { id: 'sage', label: 'Шалфей', hex: '#44725c' },
  { id: 'sand', label: 'Песок', hex: '#94633a' },
  { id: 'teal', label: 'Морской', hex: '#2dd4bf' },
  { id: 'rose', label: 'Коралл', hex: '#fb7185' },
];
