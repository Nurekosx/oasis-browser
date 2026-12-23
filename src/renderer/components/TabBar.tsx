import {
  Eye,
  Gamepad2,
  Leaf,
  Loader2,
  Moon,
  Pin,
  Plus,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { DragEvent } from 'react';
import { TABLO_URL } from '../../shared/constants.ts';
import type { TabState } from '../../shared/types.ts';

interface TabBarProps {
  tabs: TabState[];
  focusModeActive: boolean;
  gameModeActive: boolean;
  onCreateTab: () => void;
  onActivateTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onTogglePinTab: (id: string) => void;
  onReorderTabs: (fromId: string, toId: string) => void;
  onToggleFocus: () => void;
  onToggleGameMode: () => void;
}

export function TabBar({
  tabs,
  focusModeActive,
  gameModeActive,
  onCreateTab,
  onActivateTab,
  onCloseTab,
  onTogglePinTab,
  onReorderTabs,
  onToggleFocus,
  onToggleGameMode,
}: TabBarProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const handleDragStart = (event: DragEvent<HTMLDivElement>, id: string): void => {
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, id: string): void => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) {
      setDragOverId(id);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetId: string): void => {
    event.preventDefault();
    const sourceId = draggingId || event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    setDragOverId(null);
    if (sourceId && sourceId !== targetId) {
      onReorderTabs(sourceId, targetId);
    }
  };

  const handleDragEnd = (): void => {
    setDraggingId(null);
    setDragOverId(null);
  };

  return (
    <div
      className="flex h-[38px] items-center gap-1.5 border-b px-2.5"
      style={{
        background: 'var(--oasis-chrome)',
        borderColor: 'var(--oasis-border)',
      }}
    >
      <div className="flex shrink-0 items-center gap-1.5 pr-1 text-xs font-semibold tracking-wide opacity-90">
        <span
          className="flex h-5 w-5 items-center justify-center rounded-md"
          style={{
            background: 'var(--oasis-accent-soft)',
            color: 'var(--oasis-accent)',
          }}
        >
          <Leaf className="h-3.5 w-3.5" />
        </span>
        <span style={{ color: 'var(--oasis-text-muted)' }}>Оазис</span>
      </div>

      <div className="oasis-no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
        {tabs.map((tab) => {
          const isTablo = tab.url === TABLO_URL;
          const isDropTarget = dragOverId === tab.id && draggingId !== tab.id;
          return (
            <div
              key={tab.id}
              draggable
              onDragStart={(e) => handleDragStart(e, tab.id)}
              onDragOver={(e) => handleDragOver(e, tab.id)}
              onDrop={(e) => handleDrop(e, tab.id)}
              onDragEnd={handleDragEnd}
              onClick={() => onActivateTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1 && !tab.pinned) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                onTogglePinTab(tab.id);
              }}
              title={`${tab.title}${tab.pinned ? ' (закреплена, ПКМ — открепить)' : ' (ПКМ — закрепить)'}`}
              className="group flex h-[28px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors"
              style={{
                maxWidth: tab.pinned ? '120px' : '210px',
                minWidth: tab.pinned ? '40px' : '116px',
                background: tab.active ? 'var(--oasis-surface-solid)' : 'transparent',
                borderColor: isDropTarget
                  ? 'var(--oasis-accent)'
                  : tab.active
                    ? 'var(--oasis-border-strong)'
                    : 'transparent',
                color: tab.active ? 'var(--oasis-text)' : 'var(--oasis-text-muted)',
                opacity: draggingId === tab.id ? 0.55 : 1,
              }}
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                {tab.loading ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    style={{ color: 'var(--oasis-accent)' }}
                  />
                ) : tab.suspended ? (
                  <Moon className="h-3 w-3 opacity-70" />
                ) : tab.favicon && !isTablo ? (
                  <img
                    src={tab.favicon}
                    alt=""
                    className="h-3.5 w-3.5 rounded-sm object-contain"
                  />
                ) : (
                  <Leaf
                    className="h-3.5 w-3.5"
                    style={{ color: isTablo ? 'var(--oasis-accent)' : 'var(--oasis-text-subtle)' }}
                  />
                )}
              </span>

              {!tab.pinned && (
                <span className="min-w-0 flex-1 truncate font-medium">
                  {tab.title || 'Новая вкладка'}
                </span>
              )}

              {tab.pinned && (
                <Pin
                  className="h-3 w-3 shrink-0"
                  style={{ color: 'var(--oasis-accent)' }}
                />
              )}

              {!tab.pinned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  aria-label="Закрыть вкладку"
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-75"
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={onCreateTab}
          title="Новая вкладка (Ctrl+T)"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:opacity-100"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onToggleFocus}
          title="Режим фокуса и чтения (Ctrl+Shift+F)"
          className="flex h-[26px] cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors"
          style={{
            background: focusModeActive ? 'var(--oasis-accent-soft)' : 'transparent',
            borderColor: focusModeActive ? 'var(--oasis-accent)' : 'var(--oasis-border)',
            color: focusModeActive ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          <Eye className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Фокус</span>
        </button>

        <button
          type="button"
          onClick={onToggleGameMode}
          title="Игровой режим"
          className="flex h-[26px] cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors"
          style={{
            background: gameModeActive ? 'var(--oasis-accent-soft)' : 'transparent',
            borderColor: gameModeActive ? 'var(--oasis-accent)' : 'var(--oasis-border)',
            color: gameModeActive ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          <Gamepad2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Игра</span>
        </button>
      </div>
    </div>
  );
}
