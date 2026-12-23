import {
  Gamepad2,
  Languages,
  Lock,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import type { SidebarPanelId } from '../../shared/host-contracts.ts';

interface SidebarHostProps {
  activePanel: SidebarPanelId;
  onSelectPanel: (panel: SidebarPanelId) => void;
  onClose: () => void;
}

const PANELS: Array<{
  id: SidebarPanelId;
  label: string;
  title: string;
  description: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'ai',
    label: 'ИИ',
    title: 'ИИ-ассистент и браузерный агент',
    description:
      'Контекст активной вкладки, Tooken Club, LM Studio, Ollama и пошаговый агент с подтверждением действий.',
    icon: Sparkles,
  },
  {
    id: 'translator',
    label: 'Перевод',
    title: 'Перевод текста, картинок и видео',
    description:
      'Быстрый перевод выделения, всей страницы, OCR на изображениях (Tesseract / Vision) и закадровый перевод видео.',
    icon: Languages,
  },
  {
    id: 'network-ru',
    label: 'Сеть РФ',
    title: 'Гибридный обход и сертификаты Минцифры',
    description:
      'Детектор VPN (с исключением LAN: Radmin, Hamachi, ZeroTier), доменный роутинг и проверка НУЦ Минцифры РФ.',
    icon: Shield,
  },
  {
    id: 'vault',
    label: 'Сейф',
    title: 'Сейф паролей Оазиса',
    description:
      'Изолированное хранилище AES-256-GCM (scrypt), ручная подстановка по точному origin и генератор паролей.',
    icon: Lock,
  },
  {
    id: 'game-mode',
    label: 'Игра',
    title: 'Игровой режим HTML5',
    description:
      'Заморозка фоновых вкладок, полноэкранный холст без случайного Ctrl+W и локальный COOP/COEP сервер.',
    icon: Gamepad2,
  },
];

export function SidebarHost({ activePanel, onSelectPanel, onClose }: SidebarHostProps) {
  const current = PANELS.find((p) => p.id === activePanel) ?? PANELS[0];
  const Icon = current.icon;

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

      <div className="oasis-scroll flex-1 overflow-y-auto p-4">
        {/* WAVE3_MOUNT_SIDEBAR_PANELS */}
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
                Панель готова к подключению модуля
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
            {current.description}
          </p>

          <div
            className="rounded-xl border border-dashed px-3 py-2 text-[11px]"
            style={{
              borderColor: 'var(--oasis-border-strong)',
              color: 'var(--oasis-text-subtle)',
            }}
          >
            Слот <code>SidebarHost / {current.id}</code> — интерактивный интерфейс модуля подключится на этапе интеграции (Волна 3).
          </div>
        </div>
      </div>
    </aside>
  );
}
