import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Gamepad2,
  Home,
  Languages,
  Lock,
  Puzzle,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { SEARCH_ENGINES, TABLO_URL } from '../../shared/constants.ts';
import type { SidebarPanelId } from '../../shared/host-contracts.ts';
import type { SearchEngineId, TabState, VpnStatusState } from '../../shared/types.ts';

interface AddressBarProps {
  activeTab: TabState | null;
  searchEngine: SearchEngineId;
  isBookmarked: boolean;
  sidebarOpen: boolean;
  activePanel: SidebarPanelId;
  focusAddressSignal: number;
  vpnStatus: VpnStatusState | null;
  ruCertsEnabled: boolean;
  vaultEnabled: boolean;
  gameModeActive: boolean;
  onNavigate: (input: string) => void;
  onOpenInNewTab: (input: string) => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onStop: () => void;
  onHome: () => void;
  onToggleBookmark: () => void;
  onChangeSearchEngine: (engine: SearchEngineId) => void;
  onToggleSidebarPanel: (panel: SidebarPanelId) => void;
  onOpenLibrary: () => void;
  onOpenModules: () => void;
  onOpenSettings: () => void;
  onMenuOpenChange?: (open: boolean) => void;
}

const ENGINE_ORDER: SearchEngineId[] = ['yandex', 'google', 'duckduckgo', 'bing'];

export function AddressBar({
  activeTab,
  searchEngine,
  isBookmarked,
  sidebarOpen,
  activePanel,
  focusAddressSignal,
  vpnStatus,
  ruCertsEnabled,
  vaultEnabled,
  gameModeActive,
  onNavigate,
  onOpenInNewTab,
  onBack,
  onForward,
  onReload,
  onStop,
  onHome,
  onToggleBookmark,
  onChangeSearchEngine,
  onToggleSidebarPanel,
  onOpenLibrary,
  onOpenModules,
  onOpenSettings,
  onMenuOpenChange,
}: AddressBarProps) {
  const isTablo = !activeTab || activeTab.url === TABLO_URL;
  const [addressValue, setAddressValue] = useState(isTablo ? '' : (activeTab?.url ?? ''));
  const [isFocused, setIsFocused] = useState(false);
  const [engineMenuOpen, setEngineMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const engineMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isFocused) {
      setAddressValue(isTablo ? '' : (activeTab?.url ?? ''));
    }
  }, [activeTab?.url, isFocused, isTablo]);

  useEffect(() => {
    if (focusAddressSignal > 0 && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [focusAddressSignal]);

  useEffect(() => {
    onMenuOpenChange?.(engineMenuOpen);
  }, [engineMenuOpen, onMenuOpenChange]);

  useEffect(() => {
    if (!engineMenuOpen) {
      return;
    }
    const onClickOutside = (event: MouseEvent): void => {
      if (engineMenuRef.current && !engineMenuRef.current.contains(event.target as Node)) {
        setEngineMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onClickOutside);
    return () => window.removeEventListener('mousedown', onClickOutside);
  }, [engineMenuOpen]);

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = addressValue.trim();
    if (!trimmed) {
      onHome();
    } else {
      onNavigate(trimmed);
    }
    inputRef.current?.blur();
  };

  const currentEngine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.yandex;

  const panelButtons: Array<{ id: SidebarPanelId; label: string; icon: typeof Sparkles }> = [
    { id: 'ai', label: 'ИИ', icon: Sparkles },
    { id: 'translator', label: 'Перевод', icon: Languages },
    { id: 'network-ru', label: 'Сеть РФ', icon: Shield },
    { id: 'vault', label: 'Сейф', icon: Lock },
  ];

  return (
    <div
      className="flex h-[50px] items-center gap-1.5 border-b px-2.5"
      style={{
        background: 'var(--oasis-surface-solid)',
        borderColor: 'var(--oasis-border)',
      }}
    >
      {/* Navigation Controls */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          disabled={!activeTab?.canGoBack}
          onClick={onBack}
          title="Назад"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors disabled:cursor-default disabled:opacity-35"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={!activeTab?.canGoForward}
          onClick={onForward}
          title="Вперёд"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors disabled:cursor-default disabled:opacity-35"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <ArrowRight className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={activeTab?.loading ? onStop : onReload}
          title={activeTab?.loading ? 'Остановить' : 'Обновить (F5)'}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          {activeTab?.loading ? <Square className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={onHome}
          title="Табло Оазиса"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{
            color: isTablo ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
            background: isTablo ? 'var(--oasis-accent-soft)' : 'transparent',
          }}
        >
          <Home className="h-4 w-4" />
        </button>
      </div>

      {/* Omnibox */}
      <form
        onSubmit={handleSubmit}
        className="relative flex h-[34px] min-w-0 flex-1 items-center gap-1.5 rounded-xl border px-1.5 transition-all"
        style={{
          background: 'var(--oasis-input)',
          borderColor: isFocused ? 'var(--oasis-accent)' : 'var(--oasis-border)',
          boxShadow: isFocused ? '0 0 0 2px var(--oasis-accent-soft)' : 'none',
        }}
      >
        <div ref={engineMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setEngineMenuOpen((prev) => !prev)}
            title={`Поисковик: ${currentEngine.label}`}
            className="flex h-6 cursor-pointer items-center gap-0.5 rounded-lg px-1.5 text-xs font-semibold transition-colors"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            <span>{currentEngine.shortLabel}</span>
            <ChevronDown className="h-3 w-3 opacity-75" />
          </button>

          {engineMenuOpen && (
            <div
              className="absolute top-8 left-0 z-50 min-w-[152px] rounded-xl border p-1"
              style={{
                background: 'var(--oasis-surface-solid)',
                borderColor: 'var(--oasis-border-strong)',
                boxShadow: 'var(--oasis-shadow)',
              }}
            >
              {ENGINE_ORDER.map((id) => {
                const engine = SEARCH_ENGINES[id];
                const selected = id === searchEngine;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onChangeSearchEngine(id);
                      setEngineMenuOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors"
                    style={{
                      background: selected ? 'var(--oasis-accent-soft)' : 'transparent',
                      color: selected ? 'var(--oasis-accent)' : 'var(--oasis-text)',
                    }}
                  >
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-md border text-[11px] font-semibold" style={{ borderColor: 'var(--oasis-border)' }}>
                      {engine.shortLabel}
                    </span>
                    <span>{engine.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          value={addressValue}
          onFocus={(e) => {
            setIsFocused(true);
            e.currentTarget.select();
          }}
          onBlur={() => setIsFocused(false)}
          onChange={(e) => setAddressValue(e.target.value)}
          onKeyDown={(e) => {
            if ((e.altKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              const trimmed = addressValue.trim();
              if (trimmed) {
                onOpenInNewTab(trimmed);
                inputRef.current?.blur();
              }
            }
          }}
          placeholder={`Введите адрес или запрос для ${currentEngine.label}… (Ctrl+L · Alt+Enter в новой вкладке)`}
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-55"
          style={{ color: 'var(--oasis-text)' }}
        />

        {!isTablo && (
          <button
            type="button"
            onClick={onToggleBookmark}
            title={isBookmarked ? 'Убрать из закладок' : 'Добавить в закладки'}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
            style={{
              color: isBookmarked ? 'var(--oasis-warn)' : 'var(--oasis-text-subtle)',
            }}
          >
            <Star className="h-3.5 w-3.5" fill={isBookmarked ? 'currentColor' : 'none'} />
          </button>
        )}
      </form>

      {/* Quiet status badges */}
      <div className="hidden shrink-0 items-center gap-1 xl:flex">
        {vpnStatus && (
          <span
            className="flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium"
            style={{
              borderColor: 'var(--oasis-border)',
              background: vpnStatus.vpnActive ? 'var(--oasis-warn-soft)' : 'var(--oasis-accent-soft)',
              color: vpnStatus.vpnActive ? 'var(--oasis-warn)' : 'var(--oasis-accent)',
            }}
            title={
              vpnStatus.vpnActive
                ? `Обход на паузе (активен VPN: ${vpnStatus.activeAdapter ?? 'туннель'})`
                : 'Сеть РФ и обход готовы'
            }
          >
            <Shield className="h-3 w-3" />
            <span>{vpnStatus.vpnActive ? 'VPN' : 'Сеть'}</span>
          </span>
        )}
        {ruCertsEnabled && (
          <span
            className="flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium"
            style={{
              borderColor: 'var(--oasis-border)',
              background: 'var(--oasis-surface)',
              color: 'var(--oasis-text-muted)',
            }}
            title="Сертификаты НУЦ Минцифры РФ (изолированная проверка)"
          >
            <ShieldCheck className="h-3 w-3" style={{ color: 'var(--oasis-accent)' }} />
            <span>РФ</span>
          </span>
        )}
        {vaultEnabled && (
          <span
            className="flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium"
            style={{
              borderColor: 'var(--oasis-border)',
              background: 'var(--oasis-surface)',
              color: 'var(--oasis-text-muted)',
            }}
            title="Сейф паролей Оазиса"
          >
            <Lock className="h-3 w-3" />
            <span>Сейф</span>
          </span>
        )}
        {gameModeActive && (
          <span
            className="flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium"
            style={{
              borderColor: 'var(--oasis-accent)',
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
            title="Игровой режим активен"
          >
            <Gamepad2 className="h-3 w-3" />
            <span>Игра</span>
          </span>
        )}
      </div>

      {/* Right sidebar & shell buttons */}
      <div className="flex shrink-0 items-center gap-0.5 pl-0.5">
        {panelButtons.map(({ id, label, icon: Icon }) => {
          const active = sidebarOpen && activePanel === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onToggleSidebarPanel(id)}
              title={label}
              className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors"
              style={{
                background: active ? 'var(--oasis-accent-soft)' : 'transparent',
                color: active ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
              }}
            >
              <Icon className="h-4 w-4" />
              <span className="hidden lg:inline">{label}</span>
            </button>
          );
        })}

        <div
          className="mx-1 h-4 w-px"
          style={{ background: 'var(--oasis-border-strong)' }}
        />

        <button
          type="button"
          onClick={onOpenLibrary}
          title="Закладки, история и загрузки"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <Bookmark className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenModules}
          title="Менеджер модулей"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <Puzzle className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Настройки"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
