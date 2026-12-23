import { EyeOff, SunDim, Volume2, VolumeX } from 'lucide-react';
import type { NatureSoundId } from '../utils/nature-audio';

interface FocusExitPillProps {
  dimLevel: number;
  activeSound: NatureSoundId | null;
  onExit: () => void;
  onChangeDimLevel: (level: number) => void;
  onToggleSound: () => void;
}

export function FocusExitPill({
  dimLevel,
  activeSound,
  onExit,
  onChangeDimLevel,
  onToggleSound,
}: FocusExitPillProps) {
  return (
    <div
      className="flex h-[32px] w-full items-center justify-center border-b px-3"
      style={{
        background: 'var(--oasis-chrome)',
        borderColor: 'var(--oasis-border)',
      }}
    >
      <div className="flex items-center gap-3 text-xs">
        <button
          type="button"
          onClick={onExit}
          className="flex h-[22px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors"
          style={{
            background: 'var(--oasis-accent-soft)',
            borderColor: 'var(--oasis-accent)',
            color: 'var(--oasis-accent)',
          }}
        >
          <EyeOff className="h-3 w-3" />
          <span>Показать панели</span>
          <span className="opacity-65">· Esc / Ctrl+Shift+F</span>
        </button>

        <div className="flex items-center gap-1.5" style={{ color: 'var(--oasis-text-muted)' }}>
          <SunDim className="h-3.5 w-3.5" />
          <input
            type="range"
            min={0}
            max={60}
            value={Math.round(dimLevel * 100)}
            onChange={(e) => onChangeDimLevel(Number(e.target.value) / 100)}
            className="h-1 w-20 cursor-pointer accent-[var(--oasis-accent)]"
            title="Приглушение ярких сайтов"
          />
          <span className="w-8 text-[11px] tabular-nums">{Math.round(dimLevel * 100)}%</span>
        </div>

        <button
          type="button"
          onClick={onToggleSound}
          title={activeSound ? 'Выключить звук природы' : 'Включить мягкий дождь'}
          className="flex h-[22px] cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px]"
          style={{
            borderColor: 'var(--oasis-border)',
            background: activeSound ? 'var(--oasis-accent-soft)' : 'transparent',
            color: activeSound ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          {activeSound ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
          <span>{activeSound ? 'Звук вкл.' : 'Тишина'}</span>
        </button>
      </div>
    </div>
  );
}
