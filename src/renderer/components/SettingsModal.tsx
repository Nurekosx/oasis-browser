import { PanelLeft, Plus, RotateCcw, Settings, ShieldCheck, SunDim, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { ACCENT_COLOR_PRESETS, OASIS_THEMES, SEARCH_ENGINES } from '../../shared/constants.ts';
import type { OasisSettings, OasisThemeId, SearchEngineId } from '../../shared/types.ts';
import { NATURE_SOUND_OPTIONS } from '../utils/nature-audio';
import type { NatureSoundId } from '../utils/nature-audio';

interface SettingsModalProps {
  settings: OasisSettings;
  activeSound: NatureSoundId | null;
  soundVolume: number;
  onUpdateSettings: (patch: Partial<OasisSettings>) => void;
  onSetDimLevel: (level: number) => void;
  onToggleSound: (soundId: NatureSoundId) => void;
  onChangeSoundVolume: (volume: number) => void;
  onClose: () => void;
}

const ENGINE_IDS: SearchEngineId[] = ['yandex', 'google', 'duckduckgo', 'bing'];

export function SettingsModal({
  settings,
  activeSound,
  soundVolume,
  onUpdateSettings,
  onSetDimLevel,
  onToggleSound,
  onChangeSoundVolume,
  onClose,
}: SettingsModalProps) {
  const [newLan, setNewLan] = useState('');
  const [newWhitelist, setNewWhitelist] = useState('');

  const addLanExclusion = (): void => {
    const trimmed = newLan.trim();
    if (!trimmed || settings.lanExclusions.includes(trimmed)) {
      return;
    }
    onUpdateSettings({ lanExclusions: [...settings.lanExclusions, trimmed] });
    setNewLan('');
  };

  const addWhitelistDomain = (): void => {
    const cleaned = newWhitelist
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!cleaned || settings.adblockWhitelist.includes(cleaned)) {
      return;
    }
    onUpdateSettings({ adblockWhitelist: [...settings.adblockWhitelist, cleaned] });
    setNewWhitelist('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: 'rgba(12, 18, 16, 0.42)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="oasis-fade-in flex max-h-[84vh] w-full max-w-[660px] flex-col overflow-hidden rounded-2xl border"
        style={{
          background: 'var(--oasis-surface-solid)',
          borderColor: 'var(--oasis-border-strong)',
          boxShadow: 'var(--oasis-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{
                background: 'var(--oasis-accent-soft)',
                color: 'var(--oasis-accent)',
              }}
            >
              <Settings className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Настройки Оазиса
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                Палитра, поиск, звуки природы и правила сети
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--oasis-text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="oasis-scroll flex-1 space-y-5 overflow-y-auto p-5">
          {/* Themes */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Спокойные и Яндекс
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {OASIS_THEMES.filter((t) => t.category === 'calm').map((theme) => {
                const selected = settings.theme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: theme.id as OasisThemeId })}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-all"
                    style={{
                      background: selected ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface)',
                      borderColor: selected ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                    }}
                  >
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"
                      style={{
                        background: theme.swatchBg,
                        borderColor: 'rgba(128,128,128,0.2)',
                      }}
                    >
                      <span
                        className="h-5 w-5 rounded-full"
                        style={{ background: theme.swatchAccent }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                        {theme.label}
                      </div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                        {theme.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <h3 className="pt-1 text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Opera GX Неон
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {OASIS_THEMES.filter((t) => t.category === 'gx').map((theme) => {
                const selected = settings.theme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: theme.id as OasisThemeId })}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-all"
                    style={{
                      background: selected ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface)',
                      borderColor: selected ? theme.swatchAccent : 'var(--oasis-border)',
                    }}
                  >
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"
                      style={{
                        background: theme.swatchBg,
                        borderColor: theme.swatchAccent,
                        boxShadow: `0 0 10px ${theme.swatchAccent}44`,
                      }}
                    >
                      <span
                        className="h-5 w-5 rounded-full"
                        style={{ background: theme.swatchAccent }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                        {theme.label}
                      </div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                        {theme.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Custom accent color */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Свой цвет акцента
              </h3>
              {settings.customAccentColor && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ customAccentColor: '' })}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Сбросить</span>
                </button>
              )}
            </div>
            <div
              className="space-y-3 rounded-xl border p-3.5"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
              }}
            >
              <div className="flex flex-wrap gap-2">
                {ACCENT_COLOR_PRESETS.map((preset) => {
                  const selected =
                    settings.customAccentColor.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.label}
                      aria-label={preset.label}
                      onClick={() => onUpdateSettings({ customAccentColor: preset.hex })}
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
              <div className="flex items-center gap-3">
                <label
                  className="flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-xs"
                  style={{
                    background: 'var(--oasis-input)',
                    borderColor: 'var(--oasis-border)',
                    color: 'var(--oasis-text)',
                  }}
                >
                  <input
                    type="color"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(settings.customAccentColor)
                        ? settings.customAccentColor
                        : (OASIS_THEMES.find((t) => t.id === settings.theme)?.swatchAccent ?? '#44725c')
                    }
                    onChange={(e) => onUpdateSettings({ customAccentColor: e.target.value })}
                    className="h-4 w-6 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="font-mono uppercase">
                    {settings.customAccentColor || 'Из темы'}
                  </span>
                </label>
                <span className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                  Перекрашивает акценты, активную полосу вкладки и свечение фона
                </span>
              </div>
            </div>
          </section>

          {/* Left quick rail toggle */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Панель быстрого доступа
            </h3>
            <label
              className="flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
              }}
            >
              <span className="flex items-center gap-2.5 text-xs" style={{ color: 'var(--oasis-text)' }}>
                <PanelLeft className="h-4 w-4" style={{ color: 'var(--oasis-accent)' }} />
                <span>Показывать боковую панель быстрого доступа слева</span>
              </span>
              <input
                type="checkbox"
                checked={settings.showQuickRail}
                onChange={(e) => onUpdateSettings({ showQuickRail: e.target.checked })}
                className="h-4 w-4 cursor-pointer accent-[var(--oasis-accent)]"
              />
            </label>
          </section>

          {/* Search Engine */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Поисковая система по умолчанию
            </h3>
            <div className="flex flex-wrap gap-2">
              {ENGINE_IDS.map((id) => {
                const engine = SEARCH_ENGINES[id];
                const selected = settings.searchEngine === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onUpdateSettings({ searchEngine: id })}
                    className="flex h-8 cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors"
                    style={{
                      background: selected ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface)',
                      borderColor: selected ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                      color: selected ? 'var(--oasis-accent)' : 'var(--oasis-text)',
                    }}
                  >
                    <span className="font-bold">{engine.shortLabel}</span>
                    <span>{engine.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Focus mode dim & ambient sounds */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Фокус и спокойная атмосфера
            </h3>
            <div
              className="space-y-3 rounded-xl border p-3.5"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
              }}
            >
              <div className="flex items-center gap-3">
                <SunDim className="h-4 w-4 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
                <span className="text-xs" style={{ color: 'var(--oasis-text)' }}>
                  Приглушение ярких сайтов
                </span>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={Math.round(settings.focusDimLevel * 100)}
                  onChange={(e) => onSetDimLevel(Number(e.target.value) / 100)}
                  className="ml-auto h-1.5 w-32 cursor-pointer accent-[var(--oasis-accent)]"
                />
                <span className="w-9 text-right text-xs tabular-nums" style={{ color: 'var(--oasis-text-muted)' }}>
                  {Math.round(settings.focusDimLevel * 100)}%
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {NATURE_SOUND_OPTIONS.map((sound) => {
                  const active = activeSound === sound.id;
                  return (
                    <button
                      key={sound.id}
                      type="button"
                      onClick={() => onToggleSound(sound.id)}
                      className="h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium"
                      style={{
                        background: active ? 'var(--oasis-accent-soft)' : 'transparent',
                        borderColor: active ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                        color: active ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
                      }}
                    >
                      {sound.label}
                    </button>
                  );
                })}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(soundVolume * 100)}
                  onChange={(e) => onChangeSoundVolume(Number(e.target.value) / 100)}
                  className="ml-auto h-1 w-24 cursor-pointer accent-[var(--oasis-accent)]"
                  title="Громкость"
                />
              </div>
            </div>
          </section>

          {/* LAN Exclusions */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Исключения LAN-адаптеров (не считаются интернет-VPN)
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {settings.lanExclusions.map((item) => (
                <span
                  key={item}
                  className="flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px]"
                  style={{
                    background: 'var(--oasis-surface)',
                    borderColor: 'var(--oasis-border)',
                    color: 'var(--oasis-text)',
                  }}
                >
                  <span>{item}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        lanExclusions: settings.lanExclusions.filter((x) => x !== item),
                      })
                    }
                    className="cursor-pointer opacity-60 hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newLan}
                onChange={(e) => setNewLan(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addLanExclusion();
                  }
                }}
                placeholder="Добавить имя адаптера…"
                className="h-8 flex-1 rounded-lg border px-2.5 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
              <button
                type="button"
                onClick={addLanExclusion}
                className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-3 text-xs font-medium"
                style={{
                  background: 'var(--oasis-accent)',
                  color: 'var(--oasis-accent-text)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Добавить</span>
              </button>
            </div>
          </section>

          {/* Adblock whitelist */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Белый список блокировщика рекламы
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {settings.adblockWhitelist.length === 0 && (
                <span className="text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                  Список пуст — фильтрация действует на всех сайтах
                </span>
              )}
              {settings.adblockWhitelist.map((domain) => (
                <span
                  key={domain}
                  className="flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px]"
                  style={{
                    background: 'var(--oasis-surface)',
                    borderColor: 'var(--oasis-border)',
                    color: 'var(--oasis-text)',
                  }}
                >
                  <span>{domain}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        adblockWhitelist: settings.adblockWhitelist.filter((d) => d !== domain),
                      })
                    }
                    className="cursor-pointer opacity-60 hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newWhitelist}
                onChange={(e) => setNewWhitelist(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addWhitelistDomain();
                  }
                }}
                placeholder="example.com"
                className="h-8 flex-1 rounded-lg border px-2.5 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
              <button
                type="button"
                onClick={addWhitelistDomain}
                className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-3 text-xs font-medium"
                style={{
                  background: 'var(--oasis-accent)',
                  color: 'var(--oasis-accent-text)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Добавить</span>
              </button>
            </div>
          </section>

          {/* Privacy info */}
          <div
            className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[11px]"
            style={{
              background: 'var(--oasis-accent-soft)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
            <span>
              Встроенное автосохранение паролей Chromium (<code>Login Data</code>) принудительно отключено.
              Секреты API хранятся зашифрованно через Windows DPAPI (<code>secrets.enc</code>).
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
