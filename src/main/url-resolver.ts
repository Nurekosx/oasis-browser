import { SEARCH_ENGINES, TABLO_URL } from '../shared/constants.ts';
import type { SearchEngineId } from '../shared/types.ts';

export function isTabloUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim().toLowerCase();
  return trimmed === '' || trimmed === TABLO_URL || trimmed === 'oasis://newtab';
}

export function isAllowedWebUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'file:' ||
      parsed.href === 'about:blank'
    );
  } catch {
    return false;
  }
}

export function resolveAddressInput(input: string, searchEngine: SearchEngineId = 'yandex'): string {
  const trimmed = input.trim();
  if (!trimmed || isTabloUrl(trimmed)) {
    return TABLO_URL;
  }

  if (/^(https?|file):\/\//i.test(trimmed) || trimmed.toLowerCase() === 'about:blank') {
    return trimmed;
  }

  // Block dangerous schemes from being navigated directly.
  if (/^(javascript|data|vbscript|chrome|devtools):/i.test(trimmed)) {
    const engine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.yandex;
    return engine.searchUrlTemplate.replace('%s', encodeURIComponent(trimmed));
  }

  // Localhost with optional port/path.
  if (/^localhost(:\d{1,5})?(\/.*)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }

  // IPv4 address with optional port/path.
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?(\/.*)?$/.test(trimmed)) {
    return `http://${trimmed}`;
  }

  // Domain name with dot (no whitespace) -> https://
  if (!/\s/.test(trimmed) && /^[^\s.]+\.[^\s]+/.test(trimmed)) {
    return `https://${trimmed}`;
  }

  const engine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.yandex;
  return engine.searchUrlTemplate.replace('%s', encodeURIComponent(trimmed));
}

export function extractDomainLabel(rawUrl: string): string {
  if (isTabloUrl(rawUrl)) {
    return 'Табло';
  }
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '') || rawUrl;
  } catch {
    return rawUrl;
  }
}
