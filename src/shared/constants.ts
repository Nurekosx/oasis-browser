import type { OasisThemeId, SearchEngineId } from './types.ts';

export const TABLO_URL = 'oasis://tablo';

export const TOP_CHROME_HEIGHT = 88;
export const FOCUS_STRIP_HEIGHT = 32;
export const SIDEBAR_WIDTH = 388;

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

export interface OasisThemeMeta {
  id: OasisThemeId;
  label: string;
  description: string;
  swatchBg: string;
  swatchAccent: string;
  swatchSurface: string;
}

export const OASIS_THEMES: OasisThemeMeta[] = [
  {
    id: 'sage',
    label: 'Шалфей Оазиса',
    description: 'Спокойная зелень, мягкий дневной свет',
    swatchBg: '#e9efe8',
    swatchSurface: '#f6faf5',
    swatchAccent: '#4b7862',
  },
  {
    id: 'sand',
    label: 'Тёплый песок',
    description: 'Уютные песочные тона без резкого белого',
    swatchBg: '#f2ebe0',
    swatchSurface: '#fbf7f1',
    swatchAccent: '#9b6b43',
  },
  {
    id: 'night',
    label: 'Тихая ночь',
    description: 'Глубокий сине-графитовый для вечера',
    swatchBg: '#12181f',
    swatchSurface: '#1a232d',
    swatchAccent: '#6fa89c',
  },
  {
    id: 'forest',
    label: 'Туманный лес',
    description: 'Приглушённая хвоя и спокойный контраст',
    swatchBg: '#18211d',
    swatchSurface: '#212d27',
    swatchAccent: '#7fb08c',
  },
];
