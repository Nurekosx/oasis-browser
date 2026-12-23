import {
  CloudRain,
  Gamepad2,
  Home,
  Languages,
  Lock,
  Music2,
  Palette,
  Play,
  Send,
  Settings,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import { LEFT_RAIL_WIDTH, TABLO_URL } from '../../shared/constants.ts';
import type { SidebarPanelId } from '../../shared/host-contracts.ts';
import type { NatureSoundId } from '../utils/nature-audio';

interface QuickSidebarRailProps {
  activeUrl?: string;
  sidebarOpen: boolean;
  activePanel: SidebarPanelId;
  activeSound: NatureSoundId | null;
  themePopoverOpen: boolean;
  onGoHome: () => void;
  onOpenAppTab: (url: string) => void;
  onToggleSidebarPanel: (panel: SidebarPanelId) => void;
  onToggleSound: () => void;
  onToggleThemePopover: () => void;
  onOpenSettings: () => void;
}

const QUICK_APPS = [
  {
    id: 'telegram',
    label: 'Telegram',
    url: 'https://web.telegram.org',
    host: 'web.telegram.org',
    icon: Send,
  },
  {
    id: 'vk',
    label: 'ВК',
    url: 'https://vk.com',
    host: 'vk.com',
    icon: Users,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    url: 'https://www.youtube.com',
    host: 'youtube.com',
    icon: Play,
  },
  {
    id: 'yandex-music',
    label: 'Яндекс Музыка',
    url: 'https://music.yandex.ru',
    host: 'music.yandex.ru',
    icon: Music2,
  },
] as const;

const SIDEBAR_PANELS: Array<{ id: SidebarPanelId; label: string; icon: typeof Sparkles }> = [
  { id: 'ai', label: 'ИИ-агенты', icon: Sparkles },
  { id: 'translator', label: 'Переводчик', icon: Languages },
  { id: 'network-ru', label: 'Сеть РФ', icon: Shield },
  { id: 'vault', label: 'Сейф паролей', icon: Lock },
  { id: 'game-mode', label: 'Игра / GX ОЗУ', icon: Gamepad2 },
];

function matchesHost(activeUrl: string | undefined, expectedHost: string): boolean {
  if (!activeUrl || activeUrl === TABLO_URL) {
    return false;
  }
  try {
    const host = new URL(activeUrl).hostname.replace(/^www\./i, '').toLowerCase();
    return host === expectedHost || host.endsWith(`.${expectedHost}`);
  } catch {
    return false;
  }
}

export function QuickSidebarRail({
  activeUrl,
  sidebarOpen,
  activePanel,
  activeSound,
  themePopoverOpen,
  onGoHome,
  onOpenAppTab,
  onToggleSidebarPanel,
  onToggleSound,
  onToggleThemePopover,
  onOpenSettings,
}: QuickSidebarRailProps) {
  const isTablo = !activeUrl || activeUrl === TABLO_URL;

  return (
    <aside
      aria-label="Панель быстрого доступа"
      className="flex h-full shrink-0 flex-col items-center border-r py-2"
      style={{
        width: `${LEFT_RAIL_WIDTH}px`,
        background: 'var(--oasis-chrome)',
        borderColor: 'var(--oasis-border)',
      }}
    >
      <div className="flex w-full flex-col items-center gap-1">
        <RailButton
          active={isTablo}
          label="Табло"
          onClick={onGoHome}
          icon={Home}
        />

        {QUICK_APPS.map((app) => (
          <RailButton
            key={app.id}
            active={matchesHost(activeUrl, app.host)}
            label={app.label}
            onClick={() => onOpenAppTab(app.url)}
            icon={app.icon}
          />
        ))}
      </div>

      <div
        className="my-2 h-px w-6"
        style={{ background: 'var(--oasis-border-strong)' }}
      />

      <div className="flex w-full flex-col items-center gap-1">
        {SIDEBAR_PANELS.map((panel) => (
          <RailButton
            key={panel.id}
            active={sidebarOpen && activePanel === panel.id}
            label={panel.label}
            onClick={() => onToggleSidebarPanel(panel.id)}
            icon={panel.icon}
          />
        ))}
      </div>

      <div className="flex-1" />

      <div className="flex w-full flex-col items-center gap-1">
        <RailButton
          active={Boolean(activeSound)}
          label={activeSound ? 'Выключить звуки природы' : 'Включить звуки природы'}
          onClick={onToggleSound}
          icon={CloudRain}
        />
        <RailButton
          active={themePopoverOpen}
          label="Палитра и свой цвет"
          onClick={onToggleThemePopover}
          icon={Palette}
        />
        <RailButton
          active={false}
          label="Настройки"
          onClick={onOpenSettings}
          icon={Settings}
        />
      </div>
    </aside>
  );
}

interface RailButtonProps {
  active: boolean;
  label: string;
  onClick: () => void;
  icon: typeof Home;
}

function RailButton({ active, label, onClick, icon: Icon }: RailButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:opacity-100"
      style={{
        background: active ? 'var(--oasis-accent-soft)' : 'transparent',
        color: active ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
      }}
    >
      {active && (
        <span
          className="absolute top-1.5 bottom-1.5 -left-[7px] w-[2.5px] rounded-r-full"
          style={{ background: 'var(--oasis-tab-active-line, var(--oasis-accent))' }}
        />
      )}
      <Icon className="h-[17px] w-[17px]" />
    </button>
  );
}
