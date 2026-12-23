import { DEFAULT_APPEARANCE_SETTINGS, FONT_FAMILY_IDS } from '../../shared/types.ts';
import type { AppearanceSettings, FontFamilyId } from '../../shared/types.ts';

export const FONT_FAMILY_STACKS: Record<FontFamilyId, string> = {
  system: '"Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif',
  segoe: '"Segoe UI", Tahoma, Arial, sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  mono: '"Cascadia Mono", Consolas, "Courier New", monospace',
};

export interface FontFamilyOption {
  id: FontFamilyId;
  label: string;
  hint: string;
}

export const FONT_FAMILY_OPTIONS: FontFamilyOption[] = [
  { id: 'system', label: 'Системный', hint: 'Segoe UI Variable' },
  { id: 'segoe', label: 'Segoe UI', hint: 'Классический интерфейс Windows' },
  { id: 'georgia', label: 'Georgia', hint: 'С засечками' },
  { id: 'mono', label: 'Моноширинный', hint: 'Consolas / Cascadia Mono' },
];

export const MIN_FONT_SIZE_PX = 14;
export const MAX_FONT_SIZE_PX = 20;

export function clampFontSize(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_APPEARANCE_SETTINGS.fontSize;
  }
  return Math.max(MIN_FONT_SIZE_PX, Math.min(MAX_FONT_SIZE_PX, Math.round(value)));
}

export function sanitizeAppearanceForUi(raw: Partial<AppearanceSettings> | undefined | null): AppearanceSettings {
  const base: AppearanceSettings = { ...DEFAULT_APPEARANCE_SETTINGS };
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  if (typeof raw.fontFamily === 'string' && (FONT_FAMILY_IDS as string[]).includes(raw.fontFamily)) {
    base.fontFamily = raw.fontFamily;
  }
  if (typeof raw.fontSize === 'number') {
    base.fontSize = clampFontSize(raw.fontSize);
  }
  if (typeof raw.reduceMotion === 'boolean') {
    base.reduceMotion = raw.reduceMotion;
  }
  return base;
}

/**
 * Применяет санитайзенные настройки оформления к корню документа:
 * семейство шрифта и базовый размер (через rem масштабируется весь UI),
 * а также отключение анимаций.
 */
export function applyAppearance(
  root: HTMLElement,
  rawAppearance: Partial<AppearanceSettings> | undefined | null,
): void {
  const appearance = sanitizeAppearanceForUi(rawAppearance);
  root.style.setProperty('--oasis-font-family', FONT_FAMILY_STACKS[appearance.fontFamily]);
  root.style.fontSize = `${appearance.fontSize}px`;
  root.dataset.reduceMotion = appearance.reduceMotion ? 'true' : 'false';
}
