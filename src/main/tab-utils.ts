import { isTabloUrl } from './url-resolver.ts';

export interface DuplicateTabCandidate {
  id: string;
  url: string;
  pinned: boolean;
  active: boolean;
}

export function normalizeTabUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || isTabloUrl(trimmed)) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    const normalizedPath = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : '';
    return `${parsed.origin}${normalizedPath}${parsed.search}`.toLowerCase();
  } catch {
    return trimmed.replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
  }
}

export function findDuplicateTabIds(tabs: ReadonlyArray<DuplicateTabCandidate>): string[] {
  const groups = new Map<string, DuplicateTabCandidate[]>();

  for (const tab of tabs) {
    const key = normalizeTabUrl(tab.url);
    if (!key) {
      continue;
    }
    const list = groups.get(key);
    if (list) {
      list.push(tab);
    } else {
      groups.set(key, [tab]);
    }
  }

  const toClose: string[] = [];

  for (const group of groups.values()) {
    if (group.length <= 1) {
      continue;
    }
    const hasProtectedKeeper = group.some((t) => t.pinned || t.active);
    let keptFirst = false;

    for (const tab of group) {
      if (tab.pinned || tab.active) {
        continue;
      }
      if (!hasProtectedKeeper && !keptFirst) {
        keptFirst = true;
        continue;
      }
      toClose.push(tab.id);
    }
  }

  return toClose;
}

export function extractTabHostname(rawUrl: string): string | null {
  if (!rawUrl || isTabloUrl(rawUrl)) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase() || null;
  } catch {
    return null;
  }
}
