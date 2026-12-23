import { Activity, Gamepad2, HardDrive, Layers, Power } from 'lucide-react';

interface GameModeHudProps {
  fps: number | null;
  rssMb: number | null;
  suspendedTabs: number;
  busy?: boolean;
  onExit: () => void;
}

export function GameModeHud({
  fps,
  rssMb,
  suspendedTabs,
  busy = false,
  onExit,
}: GameModeHudProps) {
  return (
    <div
      className="flex h-[32px] w-full shrink-0 items-center justify-between border-b px-3"
      style={{
        background: 'var(--oasis-chrome)',
        borderColor: 'var(--oasis-accent)',
      }}
    >
      <div className="flex items-center gap-3 text-[11px]">
        <span
          className="flex h-[22px] items-center gap-1.5 rounded-full px-2.5 font-semibold"
          style={{
            background: 'var(--oasis-accent-soft)',
            color: 'var(--oasis-accent)',
          }}
        >
          <Gamepad2 className="h-3.5 w-3.5" />
          <span>Игровой режим</span>
        </span>

        <span
          className="flex items-center gap-1 tabular-nums"
          style={{ color: 'var(--oasis-text)' }}
          title="Частота кадров активной вкладки"
        >
          <Activity className="h-3 w-3" style={{ color: 'var(--oasis-accent)' }} />
          <span>FPS: {fps ?? '—'}</span>
        </span>

        <span
          className="flex items-center gap-1 tabular-nums"
          style={{ color: 'var(--oasis-text)' }}
          title="Потребление памяти основного процесса"
        >
          <HardDrive className="h-3 w-3" style={{ color: 'var(--oasis-accent)' }} />
          <span>RAM: {rssMb !== null ? `${rssMb} МБ` : '—'}</span>
        </span>

        <span
          className="hidden items-center gap-1 tabular-nums sm:flex"
          style={{ color: 'var(--oasis-text-muted)' }}
          title="Количество замороженных фоновых вкладок"
        >
          <Layers className="h-3 w-3" />
          <span>Заморожено: {suspendedTabs}</span>
        </span>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={onExit}
        className="flex h-[22px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition-opacity disabled:opacity-60"
        style={{
          background: 'var(--oasis-danger-soft)',
          borderColor: 'var(--oasis-danger)',
          color: 'var(--oasis-danger)',
        }}
      >
        <Power className="h-3 w-3" />
        <span>Выйти из игрового режима</span>
      </button>
    </div>
  );
}
