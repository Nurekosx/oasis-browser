import { Palette, RotateCcw, X } from 'lucide-react';
import { ACCENT_COLOR_PRESETS, OASIS_THEMES } from '../../shared/constants.ts';
import type { OasisThemeId } from '../../shared/types.ts';

interface ThemeQuickPopoverProps {
  activeTheme: OasisThemeId;
  customAccentColor: string;
  onSelectTheme: (theme: OasisThemeId) => void;
  onChangeCustomAccent: (hex: string) => void;
  onClose: () => void;
}

export function ThemeQuickPopover({
  activeTheme,
  customAccentColor,
  onSelectTheme,
  onChangeCustomAccent,
  onClose,
}: ThemeQuickPopoverProps) {
  const calmThemes = OASIS_THEMES.filter((t) => t.category === 'calm');
  const gxThemes = OASIS_THEMES.filter((t) => t.category === 'gx');
  const activeMeta = OASIS_THEMES.find((t) => t.id === activeTheme) ?? OASIS_THEMES[0];
  const colorPickerValue = /^#[0-9a-fA-F]{6}$/.test(customAccentColor)
    ? customAccentColor
    : activeMeta.swatchAccent;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end pt-[42px] pr-3"
      style={{ background: 'rgba(10, 12, 16, 0.28)' }}
      onClick={onClose}
    >
      <div
        className="oasis-fade-in flex max-h-[82vh] w-[396px] flex-col overflow-hidden rounded-2xl border"
        style={{
          background: 'var(--oasis-surface-solid)',
          borderColor: 'var(--oasis-border-strong)',
          boxShadow: 'var(--oasis-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-2.5"
          style={{ borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4" style={{ color: 'var(--oasis-accent)' }} />
            <span className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Темы Opera GX / Яндекс и свой цвет
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--oasis-text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="oasis-scroll flex-1 space-y-4 overflow-y-auto p-3.5">
          {/* Calm & Yandex */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text-muted)' }}>
              Спокойные и Яндекс
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {calmThemes.map((theme) => {
                const selected = activeTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onSelectTheme(theme.id)}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border p-2 text-left transition-all"
                    style={{
                      background: selected ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface)',
                      borderColor: selected ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                    }}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                      style={{
                        background: theme.swatchBg,
                        borderColor: 'rgba(128,128,128,0.22)',
                      }}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full"
                        style={{ background: theme.swatchAccent }}
                      />
                    </span>
                    <span className="truncate text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
                      {theme.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Opera GX Neon */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text-muted)' }}>
              Opera GX Неон
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {gxThemes.map((theme) => {
                const selected = activeTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onSelectTheme(theme.id)}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border p-2 text-left transition-all"
                    style={{
                      background: selected ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface)',
                      borderColor: selected ? theme.swatchAccent : 'var(--oasis-border)',
                    }}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                      style={{
                        background: theme.swatchBg,
                        borderColor: theme.swatchAccent,
                        boxShadow: `0 0 8px ${theme.swatchAccent}44`,
                      }}
                    >
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ background: theme.swatchAccent }}
                      />
                    </span>
                    <span className="truncate text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
                      {theme.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Custom accent */}
          <section
            className="space-y-2.5 rounded-xl border p-3"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Свой цвет браузера
              </span>
              {customAccentColor && (
                <button
                  type="button"
                  onClick={() => onChangeCustomAccent('')}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Сбросить</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {ACCENT_COLOR_PRESETS.map((preset) => {
                const selected = customAccentColor.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.label}
                    aria-label={preset.label}
                    onClick={() => onChangeCustomAccent(preset.hex)}
                    className="h-6 w-6 cursor-pointer rounded-full border-2 transition-transform hover:scale-110"
                    style={{
                      background: preset.hex,
                      borderColor: selected ? 'var(--oasis-text)' : 'transparent',
                      boxShadow: selected ? `0 0 8px ${preset.hex}` : 'none',
                    }}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <label
                className="flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-[11px] font-medium"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              >
                <input
                  type="color"
                  value={colorPickerValue}
                  onChange={(e) => onChangeCustomAccent(e.target.value)}
                  className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="font-mono uppercase">{colorPickerValue}</span>
              </label>
              <span className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                {customAccentColor ? 'Акцент задан вручную' : 'Акцент из текущей темы'}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
