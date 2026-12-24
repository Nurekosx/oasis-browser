import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  PanelLeft,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
  SunDim,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ACCENT_COLOR_PRESETS, OASIS_THEMES, SEARCH_ENGINES } from '../../shared/constants.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import { DEFAULT_APPEARANCE_SETTINGS } from '../../shared/types.ts';
import type {
  AppearanceSettings,
  FontFamilyId,
  OasisSettings,
  OasisThemeId,
  SearchEngineId,
} from '../../shared/types.ts';
import { FONT_FAMILY_OPTIONS, MAX_FONT_SIZE_PX, MIN_FONT_SIZE_PX } from '../utils/appearance';
import { NATURE_SOUND_OPTIONS } from '../utils/nature-audio';
import type { NatureSoundId } from '../utils/nature-audio';
import { DefaultBrowserSection, ImportSection, UpdatesSection } from './SettingsSystemSections';

interface VaultStatusDto {
  exists: boolean;
  unlocked: boolean;
  deviceBound: boolean;
  entryCount: number;
}

function formatVaultError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const marker = 'Error invoking remote method';
  if (raw.includes(marker)) {
    const parts = raw.split(': ');
    return parts.slice(2).join(': ') || raw;
  }
  return raw;
}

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

  // Vault master-password change
  const [vaultStatus, setVaultStatus] = useState<VaultStatusDto | null>(null);
  const [vaultLoading, setVaultLoading] = useState(true);
  const [currentMaster, setCurrentMaster] = useState('');
  const [newMaster, setNewMaster] = useState('');
  const [confirmNewMaster, setConfirmNewMaster] = useState('');
  const [showMasterPasswords, setShowMasterPasswords] = useState(false);
  const [masterBusy, setMasterBusy] = useState(false);
  const [masterError, setMasterError] = useState<string | null>(null);
  const [masterNotice, setMasterNotice] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    const loadVaultStatus = async (): Promise<void> => {
      try {
        const next = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.getStatus);
        if (!disposed && next) {
          setVaultStatus(next);
        }
      } catch {
        if (!disposed) {
          setVaultStatus(null);
        }
      } finally {
        if (!disposed) {
          setVaultLoading(false);
        }
      }
    };

    void loadVaultStatus();
    const offVault = window.oasis.on(OASIS_IPC.vault.getStatus, (payload) => {
      const next = payload as VaultStatusDto | undefined;
      if (next && typeof next === 'object') {
        setVaultStatus(next);
      }
    });

    return () => {
      disposed = true;
      offVault();
    };
  }, []);

  const appearance: AppearanceSettings = settings.appearance ?? DEFAULT_APPEARANCE_SETTINGS;

  const updateAppearance = (patch: Partial<AppearanceSettings>): void => {
    onUpdateSettings({ appearance: { ...appearance, ...patch } });
  };

  const handleChangeMasterPassword = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setMasterError(null);
    setMasterNotice(null);

    if (!vaultStatus?.exists) {
      setMasterError('Сейф паролей ещё не создан');
      return;
    }
    if (!currentMaster) {
      setMasterError('Введите текущий мастер-пароль');
      return;
    }
    if (newMaster.length < 8) {
      setMasterError('Новый мастер-пароль должен быть не короче 8 символов');
      return;
    }
    if (newMaster !== confirmNewMaster) {
      setMasterError('Новые пароли не совпадают');
      return;
    }
    if (newMaster === currentMaster) {
      setMasterError('Новый мастер-пароль должен отличаться от текущего');
      return;
    }

    setMasterBusy(true);
    try {
      const nextStatus = await window.oasis.invoke<VaultStatusDto>(
        OASIS_IPC.vault.changeMasterPassword,
        { currentPassword: currentMaster, newPassword: newMaster },
      );
      if (nextStatus) {
        setVaultStatus(nextStatus);
      }
      setCurrentMaster('');
      setNewMaster('');
      setConfirmNewMaster('');
      setShowMasterPasswords(false);
      setMasterNotice('Мастер-пароль изменён: сейф перешифрован с новой солью');
    } catch (err) {
      setMasterError(formatVaultError(err));
    } finally {
      setMasterBusy(false);
    }
  };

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

          {/* Fonts & appearance */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Шрифт и оформление
              </h3>
              <button
                type="button"
                onClick={() => onUpdateSettings({ appearance: { ...DEFAULT_APPEARANCE_SETTINGS } })}
                className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                style={{ color: 'var(--oasis-text-muted)' }}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Сбросить</span>
              </button>
            </div>
            <div
              className="space-y-3.5 rounded-xl border p-3.5"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
              }}
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--oasis-text)' }}>
                  <Type className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
                  <span>Шрифт интерфейса</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {FONT_FAMILY_OPTIONS.map((option) => {
                    const selected = appearance.fontFamily === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        title={option.hint}
                        onClick={() => updateAppearance({ fontFamily: option.id as FontFamilyId })}
                        className="flex h-8 cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs transition-colors"
                        style={{
                          background: selected ? 'var(--oasis-accent-soft)' : 'var(--oasis-input)',
                          borderColor: selected ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                          color: selected ? 'var(--oasis-accent)' : 'var(--oasis-text)',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: {
                              system: 'var(--font-sans)',
                              segoe: '"Segoe UI", Tahoma, Arial, sans-serif',
                              georgia: 'Georgia, "Times New Roman", serif',
                              mono: '"Cascadia Mono", Consolas, monospace',
                            }[option.id],
                          }}
                        >
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs" style={{ color: 'var(--oasis-text)' }}>
                  Размер шрифта и элементов
                </span>
                <input
                  type="range"
                  min={MIN_FONT_SIZE_PX}
                  max={MAX_FONT_SIZE_PX}
                  step={1}
                  value={appearance.fontSize}
                  onChange={(e) => updateAppearance({ fontSize: Number(e.target.value) })}
                  className="ml-auto h-1.5 w-32 cursor-pointer accent-[var(--oasis-accent)]"
                  aria-label="Размер шрифта и элементов интерфейса"
                />
                <span
                  className="w-10 text-right text-xs tabular-nums"
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  {appearance.fontSize} px
                </span>
              </div>

              <label
                className="flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2"
                style={{ borderColor: 'var(--oasis-border)', background: 'var(--oasis-input)' }}
              >
                <span className="text-xs" style={{ color: 'var(--oasis-text)' }}>
                  Уменьшить анимации и переходы
                </span>
                <input
                  type="checkbox"
                  checked={appearance.reduceMotion}
                  onChange={(e) => updateAppearance({ reduceMotion: e.target.checked })}
                  className="h-4 w-4 cursor-pointer accent-[var(--oasis-accent)]"
                />
              </label>

              <div
                className="rounded-lg border px-3 py-2 text-[11px]"
                style={{
                  borderColor: 'var(--oasis-border)',
                  background: 'var(--oasis-input)',
                  color: 'var(--oasis-text-muted)',
                  fontFamily: {
                    system: 'var(--font-sans)',
                    segoe: '"Segoe UI", Tahoma, Arial, sans-serif',
                    georgia: 'Georgia, "Times New Roman", serif',
                    mono: '"Cascadia Mono", Consolas, monospace',
                  }[appearance.fontFamily],
                }}
              >
                Пример текста: Съешь же ещё этих мягких французских булок — 0123456789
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

          {/* Vault master password */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Сейф паролей — смена мастер-пароля
            </h3>
            <div
              className="space-y-3 rounded-xl border p-3.5"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
              }}
            >
              {vaultLoading ? (
                <div className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                  Проверяем состояние сейфа…
                </div>
              ) : !vaultStatus?.exists ? (
                <div className="flex items-start gap-2 text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
                  <span>
                    Сейф ещё не создан. Создайте его в боковой панели «Сейф» — после этого мастер-пароль
                    можно будет сменить здесь.
                  </span>
                </div>
              ) : (
                <form onSubmit={(e) => void handleChangeMasterPassword(e)} className="space-y-2.5" autoComplete="off">
                  <div className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
                    Записи ({vaultStatus.entryCount}) будут перешифрованы с новой случайной солью.
                    Привязка к устройству {vaultStatus.deviceBound ? 'включена' : 'выключена'}.
                    {!vaultStatus.unlocked && ' Сейф сейчас заблокирован: для смены пароля введите текущий мастер-пароль.'}
                  </div>

                  <div className="relative flex items-center">
                    <input
                      type={showMasterPasswords ? 'text' : 'password'}
                      value={currentMaster}
                      onChange={(e) => setCurrentMaster(e.target.value)}
                      placeholder="Текущий мастер-пароль"
                      autoComplete="current-password"
                      className="h-8 w-full rounded-xl border px-2.5 pr-8 text-xs outline-none"
                      style={{
                        background: 'var(--oasis-input)',
                        borderColor: 'var(--oasis-border)',
                        color: 'var(--oasis-text)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowMasterPasswords((v) => !v)}
                      title={showMasterPasswords ? 'Скрыть пароли' : 'Показать пароли'}
                      className="absolute right-1.5 cursor-pointer p-1"
                      style={{ color: 'var(--oasis-text-subtle)' }}
                    >
                      {showMasterPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type={showMasterPasswords ? 'text' : 'password'}
                      value={newMaster}
                      onChange={(e) => setNewMaster(e.target.value)}
                      placeholder="Новый мастер-пароль (от 8 символов)"
                      autoComplete="new-password"
                      className="h-8 min-w-0 rounded-xl border px-2.5 text-xs outline-none"
                      style={{
                        background: 'var(--oasis-input)',
                        borderColor: 'var(--oasis-border)',
                        color: 'var(--oasis-text)',
                      }}
                    />
                    <input
                      type={showMasterPasswords ? 'text' : 'password'}
                      value={confirmNewMaster}
                      onChange={(e) => setConfirmNewMaster(e.target.value)}
                      placeholder="Повторите новый пароль"
                      autoComplete="new-password"
                      className="h-8 min-w-0 rounded-xl border px-2.5 text-xs outline-none"
                      style={{
                        background: 'var(--oasis-input)',
                        borderColor: 'var(--oasis-border)',
                        color: 'var(--oasis-text)',
                      }}
                    />
                  </div>

                  {masterError && (
                    <div
                      className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
                      style={{
                        background: 'var(--oasis-danger-soft)',
                        borderColor: 'var(--oasis-danger)',
                        color: 'var(--oasis-danger)',
                      }}
                    >
                      {masterError}
                    </div>
                  )}

                  {masterNotice && (
                    <div
                      className="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px]"
                      style={{
                        background: 'var(--oasis-accent-soft)',
                        borderColor: 'var(--oasis-border)',
                        color: 'var(--oasis-accent)',
                      }}
                    >
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>{masterNotice}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end">
                    <button
                      type="submit"
                      disabled={masterBusy}
                      className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors disabled:opacity-60"
                      style={{
                        background: 'var(--oasis-accent)',
                        color: 'var(--oasis-accent-text)',
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>{masterBusy ? 'Перешифровка…' : 'Изменить мастер-пароль'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </section>

          {/* Auto-update */}
          <UpdatesSection />

          {/* Import from other browsers + CSV */}
          <ImportSection />

          {/* Default browser */}
          <DefaultBrowserSection />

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
