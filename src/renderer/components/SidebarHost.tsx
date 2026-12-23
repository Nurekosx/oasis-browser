import {
  Gamepad2,
  Languages,
  Lock,
  Power,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { SidebarPanelId } from '../../shared/host-contracts.ts';
import type { ModuleStatus, OasisModuleId } from '../../shared/module-contract.ts';
import { AiSidebarPanel } from '../modules/ai-agents/AiSidebarPanel';
import { NetworkRuPanel } from '../modules/network-ru/NetworkRuPanel';
import { TranslatorSidebarPanel } from '../modules/translator/TranslatorSidebarPanel';
import { GameModePanel } from '../modules/vault-gamemode/GameModePanel';
import { VaultSidebarPanel } from '../modules/vault-gamemode/VaultSidebarPanel';

interface SidebarHostProps {
  activePanel: SidebarPanelId;
  modules: ModuleStatus[];
  activeUrl?: string;
  activeTitle?: string;
  onSelectPanel: (panel: SidebarPanelId) => void;
  onToggleModule: (id: OasisModuleId, enabled: boolean) => Promise<void>;
  onOpenSettings: () => void;
  onClose: () => void;
}

const PANELS: Array<{
  id: SidebarPanelId;
  label: string;
  title: string;
  description: string;
  requiredModules: OasisModuleId[];
  icon: typeof Sparkles;
}> = [
  {
    id: 'ai',
    label: 'ИИ',
    title: 'ИИ-ассистент и браузерный агент',
    description:
      'Контекст активной вкладки, Tooken Club, LM Studio, Ollama и пошаговый агент с подтверждением действий.',
    requiredModules: ['ai-agents'],
    icon: Sparkles,
  },
  {
    id: 'translator',
    label: 'Перевод',
    title: 'Перевод текста, картинок и видео',
    description:
      'Быстрый перевод выделения, всей страницы, OCR на изображениях (Tesseract / Vision) и закадровый перевод видео.',
    requiredModules: ['translator'],
    icon: Languages,
  },
  {
    id: 'network-ru',
    label: 'Сеть РФ',
    title: 'Гибридный обход и сертификаты Минцифры',
    description:
      'Детектор VPN (с исключением LAN: Radmin, Hamachi, ZeroTier), доменный роутинг и проверка НУЦ Минцифры РФ.',
    requiredModules: ['bypass', 'ru-certs'],
    icon: Shield,
  },
  {
    id: 'vault',
    label: 'Сейф',
    title: 'Сейф паролей Оазиса',
    description:
      'Изолированное хранилище AES-256-GCM (scrypt), ручная подстановка по точному origin и генератор паролей.',
    requiredModules: ['password-vault'],
    icon: Lock,
  },
  {
    id: 'game-mode',
    label: 'Игра',
    title: 'Игровой режим HTML5',
    description:
      'Заморозка фоновых вкладок, полноэкранный холст без случайного Ctrl+W и локальный COOP/COEP сервер.',
    requiredModules: ['game-mode'],
    icon: Gamepad2,
  },
];

export function SidebarHost({
  activePanel,
  modules,
  activeUrl,
  activeTitle,
  onSelectPanel,
  onToggleModule,
  onOpenSettings,
  onClose,
}: SidebarHostProps) {
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState<string | null>(null);

  const current = PANELS.find((p) => p.id === activePanel) ?? PANELS[0];
  const Icon = current.icon;

  const isModuleActive = (id: OasisModuleId): boolean =>
    Boolean(modules.find((m) => m.id === id)?.active);

  const panelReady = current.requiredModules.some((id) => isModuleActive(id));

  const handleEnableRequired = async (): Promise<void> => {
    setEnabling(true);
    setEnableError(null);
    try {
      for (const modId of current.requiredModules) {
        if (!isModuleActive(modId)) {
          await onToggleModule(modId, true);
        }
      }
    } catch (err) {
      setEnableError(err instanceof Error ? err.message : String(err));
    } finally {
      setEnabling(false);
    }
  };

  const renderPanelContent = () => {
    if (!panelReady) {
      return (
        <div
          className="oasis-fade-in flex flex-col gap-3 rounded-2xl border p-4"
          style={{
            background: 'var(--oasis-surface)',
            borderColor: 'var(--oasis-border)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{
                background: 'var(--oasis-accent-soft)',
                color: 'var(--oasis-accent)',
              }}
            >
              <Icon className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold" style={{ color: 'var(--oasis-text)' }}>
                {current.title}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                Модуль сейчас выгружен из памяти
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
            {current.description}
          </p>

          {enableError && (
            <div
              className="rounded-xl border px-3 py-2 text-[11px]"
              style={{
                background: 'var(--oasis-danger-soft)',
                borderColor: 'var(--oasis-danger)',
                color: 'var(--oasis-danger)',
              }}
            >
              {enableError}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={enabling}
              onClick={() => void handleEnableRequired()}
              className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-opacity disabled:opacity-60"
              style={{
                background: 'var(--oasis-accent)',
                color: 'var(--oasis-accent-text)',
              }}
            >
              <Power className="h-3.5 w-3.5" />
              <span>{enabling ? 'Запуск…' : 'Включить модуль'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="h-9 cursor-pointer rounded-xl border px-3 text-xs font-medium"
              style={{
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text-muted)',
              }}
            >
              Настройки
            </button>
          </div>
        </div>
      );
    }

    switch (current.id) {
      case 'ai':
        return <AiSidebarPanel />;
      case 'translator':
        return <TranslatorSidebarPanel />;
      case 'network-ru':
        return <NetworkRuPanel />;
      case 'vault':
        return <VaultSidebarPanel />;
      case 'game-mode':
        return <GameModePanel />;
    }
  };

  return (
    <aside
      className="flex h-full w-[388px] shrink-0 flex-col border-l"
      style={{
        background: 'var(--oasis-surface-solid)',
        borderColor: 'var(--oasis-border)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-2"
        style={{ borderColor: 'var(--oasis-border)' }}
      >
        <div className="flex items-center gap-1">
          {PANELS.map((panel) => {
            const PanelIcon = panel.icon;
            const selected = panel.id === current.id;
            return (
              <button
                key={panel.id}
                type="button"
                onClick={() => onSelectPanel(panel.id)}
                title={panel.title}
                className="flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors"
                style={{
                  background: selected ? 'var(--oasis-accent-soft)' : 'transparent',
                  color: selected ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
                }}
              >
                <PanelIcon className="h-3.5 w-3.5" />
                <span>{panel.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Скрыть боковую панель"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {(activeTitle || activeUrl) && (
        <div
          className="truncate border-b px-3 py-1.5 text-[10.5px]"
          style={{
            borderColor: 'var(--oasis-border)',
            color: 'var(--oasis-text-subtle)',
            background: 'var(--oasis-chrome)',
          }}
          title={activeUrl || activeTitle}
        >
          Вкладка: <span style={{ color: 'var(--oasis-text-muted)' }}>{activeTitle || activeUrl}</span>
        </div>
      )}

      <div className="oasis-scroll flex-1 overflow-y-auto p-3.5">
        {renderPanelContent()}
      </div>
    </aside>
  );
}
