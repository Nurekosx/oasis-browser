import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Gamepad2,
  Leaf,
  Loader2,
  Moon,
  Palette,
  PanelLeft,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, MouseEvent as ReactMouseEvent, WheelEvent } from 'react';
import { TABLO_URL } from '../../shared/constants.ts';
import type { TabState } from '../../shared/types.ts';

interface TabBarProps {
  tabs: TabState[];
  focusModeActive: boolean;
  gameModeActive: boolean;
  quickRailOpen: boolean;
  allTabsOpen: boolean;
  themePopoverOpen: boolean;
  onToggleQuickRail: () => void;
  onCreateTab: () => void;
  onOpenUrlInNewTab: (url: string) => void;
  onCreateTabAfter: (afterId: string) => void;
  onDuplicateTab: (id: string) => void;
  onReopenClosedTab: () => void;
  onActivateTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCloseOtherTabs: (keepId: string) => void;
  onCloseTabsToRight: (fromId: string) => void;
  onTogglePinTab: (id: string) => void;
  onToggleMuteTab: (id: string) => void;
  onSuspendTab: (id: string) => void;
  onReorderTabs: (fromId: string, toId: string) => void;
  onToggleAllTabs: () => void;
  onToggleThemePopover: () => void;
  onToggleFocus: () => void;
  onToggleGameMode: () => void;
  onMenuOpenChange: (open: boolean) => void;
}

interface ContextMenuState {
  tabId: string;
  x: number;
  y: number;
}

export function TabBar({
  tabs,
  focusModeActive,
  gameModeActive,
  quickRailOpen,
  allTabsOpen,
  themePopoverOpen,
  onToggleQuickRail,
  onCreateTab,
  onOpenUrlInNewTab,
  onCreateTabAfter,
  onDuplicateTab,
  onReopenClosedTab,
  onActivateTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onTogglePinTab,
  onToggleMuteTab,
  onSuspendTab,
  onReorderTabs,
  onToggleAllTabs,
  onToggleThemePopover,
  onToggleFocus,
  onToggleGameMode,
  onMenuOpenChange,
}: TabBarProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [linkDragActive, setLinkDragActive] = useState(false);

  const stripRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevTabCountRef = useRef(tabs.length);

  const activeTabId = tabs.find((t) => t.active)?.id ?? null;

  const updateScrollButtons = useCallback((): void => {
    const el = stripRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = stripRef.current;
    if (!el) {
      return;
    }
    const observer = new ResizeObserver(() => {
      updateScrollButtons();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [tabs.length, updateScrollButtons]);

  useEffect(() => {
    if (activeTabId) {
      const node = tabRefs.current.get(activeTabId);
      node?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (tabs.length > prevTabCountRef.current && stripRef.current) {
      stripRef.current.scrollLeft = stripRef.current.scrollWidth;
    }
    prevTabCountRef.current = tabs.length;
    window.requestAnimationFrame(updateScrollButtons);
  }, [activeTabId, tabs.length, updateScrollButtons]);

  useEffect(() => {
    onMenuOpenChange(Boolean(contextMenu));
  }, [contextMenu, onMenuOpenChange]);

  useEffect(() => {
    if (!contextMenu) {
      return;
    }
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [contextMenu]);

  const scrollStrip = (delta: number): void => {
    const el = stripRef.current;
    if (!el) {
      return;
    }
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>): void => {
    const el = stripRef.current;
    if (!el) {
      return;
    }
    const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
    if (delta !== 0) {
      el.scrollLeft += delta;
      updateScrollButtons();
    }
  };

  const handleDoubleClickStrip = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) {
      onCreateTab();
    }
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, id: string): void => {
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, id: string): void => {
    if (isLinkDrag(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) {
      setDragOverId(id);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetId: string): void => {
    if (isLinkDrag(event)) {
      event.preventDefault();
      event.stopPropagation();
      setLinkDragActive(false);
      const url = event.dataTransfer.getData('application/x-oasis-link');
      if (url) {
        onOpenUrlInNewTab(url);
      }
      return;
    }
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
    setLinkDragActive(false);
  };

  const isLinkDrag = (event: DragEvent<HTMLDivElement>): boolean => {
    // Custom MIME type is the primary marker. As a robust fallback, the tile
    // drag allows copy+move (link) while the tab drag allows only move —
    // `dataTransfer.types` is not guaranteed to list custom types in every
    // Chromium build, so `effectAllowed` is used as a second signal.
    if (Array.from(event.dataTransfer.types).includes('application/x-oasis-link')) {
      return true;
    }
    return event.dataTransfer.effectAllowed === 'copyMove';
  };

  const handleStripDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!isLinkDrag(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!linkDragActive) {
      setLinkDragActive(true);
    }
  };

  const handleStripDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (!isLinkDrag(event)) {
      return;
    }
    const related = event.relatedTarget as Node | null;
    if (!related || !event.currentTarget.contains(related)) {
      setLinkDragActive(false);
    }
  };

  const handleStripDrop = (event: DragEvent<HTMLDivElement>): void => {
    if (!isLinkDrag(event)) {
      return;
    }
    event.preventDefault();
    setLinkDragActive(false);
    const url = event.dataTransfer.getData('application/x-oasis-link');
    if (url) {
      onOpenUrlInNewTab(url);
    }
  };

  const contextTab = contextMenu ? tabs.find((t) => t.id === contextMenu.tabId) ?? null : null;
  const contextTabIndex = contextTab ? tabs.findIndex((t) => t.id === contextTab.id) : -1;
  const hasRightTabs = contextTabIndex >= 0 && tabs.slice(contextTabIndex + 1).some((t) => !t.pinned);
  const hasOtherTabs = contextTab ? tabs.some((t) => t.id !== contextTab.id && !t.pinned) : false;
  const canSuspendContext = Boolean(
    contextTab && !contextTab.active && contextTab.url !== TABLO_URL && !contextTab.suspended,
  );

  return (
    <div
      className="flex h-[38px] items-center gap-1 border-b px-2"
      style={{
        background: 'var(--oasis-chrome)',
        borderColor: 'var(--oasis-border)',
      }}
    >
      {/* Left rail toggle + logo */}
      <div className="flex shrink-0 items-center gap-1 pr-0.5">
        <button
          type="button"
          onClick={onToggleQuickRail}
          title={quickRailOpen ? 'Скрыть левую панель быстрого доступа' : 'Показать левую панель быстрого доступа'}
          aria-label="Панель быстрого доступа"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{
            background: quickRailOpen ? 'var(--oasis-accent-soft)' : 'transparent',
            color: quickRailOpen ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <div className="flex items-center gap-1 pr-0.5 text-xs font-semibold tracking-wide opacity-90">
          <span
            className="flex h-5 w-5 items-center justify-center rounded-md"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            <Leaf className="h-3.5 w-3.5" />
          </span>
          <span className="hidden md:inline" style={{ color: 'var(--oasis-text-muted)' }}>
            Оазис
          </span>
        </div>
      </div>

      {/* Scroll left button */}
      <button
        type="button"
        disabled={!canScrollLeft}
        onClick={() => scrollStrip(-240)}
        title="Прокрутить вкладки влево"
        aria-label="Прокрутить вкладки влево"
        className="flex h-7 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md transition-opacity disabled:cursor-default disabled:opacity-25"
        style={{ color: 'var(--oasis-text-muted)' }}
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </button>

      {/* Scrollable tab strip */}
      <div
        ref={stripRef}
        onScroll={updateScrollButtons}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClickStrip}
        onDragOver={handleStripDragOver}
        onDragLeave={handleStripDragLeave}
        onDrop={handleStripDrop}
        className="oasis-no-scrollbar relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1"
        style={
          linkDragActive
            ? { boxShadow: 'inset 0 0 0 2px var(--oasis-accent)', borderRadius: '12px' }
            : undefined
        }
      >
        {tabs.map((tab) => {
          const isTablo = tab.url === TABLO_URL;
          const isDropTarget = dragOverId === tab.id && draggingId !== tab.id;
          return (
            <div
              key={tab.id}
              ref={(node) => {
                if (node) {
                  tabRefs.current.set(tab.id, node);
                } else {
                  tabRefs.current.delete(tab.id);
                }
              }}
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
                setContextMenu({
                  tabId: tab.id,
                  x: Math.min(e.clientX, window.innerWidth - 240),
                  y: Math.min(e.clientY, window.innerHeight - 280),
                });
              }}
              title={`${tab.title}${tab.pinned ? ' (закреплена)' : ''}${tab.suspended ? ' — усыплена' : ''}`}
              className="group relative flex h-[28px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-lg border px-2 text-xs transition-colors"
              style={{
                flex: tab.pinned ? '0 0 40px' : '1 1 176px',
                minWidth: tab.pinned ? '40px' : '86px',
                maxWidth: tab.pinned ? '40px' : '210px',
                background: tab.active ? 'var(--oasis-surface-solid)' : 'transparent',
                borderColor: isDropTarget
                  ? 'var(--oasis-accent)'
                  : tab.active
                    ? 'var(--oasis-border-strong)'
                    : 'transparent',
                color: tab.active ? 'var(--oasis-text)' : 'var(--oasis-text-muted)',
                opacity: draggingId === tab.id ? 0.55 : tab.suspended ? 0.72 : 1,
                justifyContent: tab.pinned ? 'center' : 'flex-start',
              }}
            >
              {/* Top neon / calm active line */}
              {tab.active && (
                <span
                  className="pointer-events-none absolute top-0 right-1 left-1 h-[2px] rounded-full"
                  style={{ background: 'var(--oasis-tab-active-line, var(--oasis-accent))' }}
                />
              )}

              <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                {tab.loading ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    style={{ color: 'var(--oasis-accent)' }}
                  />
                ) : tab.suspended ? (
                  <Moon className="h-3 w-3 opacity-75" />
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

              {tab.pinned && (tab.audible || tab.muted) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMuteTab(tab.id);
                  }}
                  title={tab.muted ? 'Включить звук' : 'Выключить звук'}
                  className="absolute right-0.5 bottom-0.5 flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full"
                  style={{
                    background: 'var(--oasis-surface-solid)',
                    color: 'var(--oasis-accent)',
                  }}
                >
                  {tab.muted ? <VolumeX className="h-2.5 w-2.5" /> : <Volume2 className="h-2.5 w-2.5" />}
                </button>
              )}

              {!tab.pinned && (tab.audible || tab.muted) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMuteTab(tab.id);
                  }}
                  title={tab.muted ? 'Включить звук на вкладке' : 'Выключить звук на вкладке'}
                  aria-label={tab.muted ? 'Включить звук' : 'Выключить звук'}
                  className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:opacity-100"
                  style={{
                    color: tab.muted ? 'var(--oasis-danger)' : 'var(--oasis-accent)',
                  }}
                >
                  {tab.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                </button>
              )}

              {!tab.pinned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  aria-label="Закрыть вкладку"
                  className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity hover:opacity-100 ${
                    tab.active ? 'opacity-70' : 'opacity-0 group-hover:opacity-75'
                  }`}
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        {/* Floating New Tab button — sits next to the last tab when few tabs, pins to the right edge when the strip overflows */}
        <button
          type="button"
          onClick={onCreateTab}
          title="Новая вкладка (Ctrl+T)"
          aria-label="Новая вкладка"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors"
          style={{
            position: 'sticky',
            right: 0,
            zIndex: 1,
            background: linkDragActive ? 'var(--oasis-accent)' : 'var(--oasis-chrome)',
            borderColor: linkDragActive ? 'var(--oasis-accent)' : 'var(--oasis-border)',
            color: linkDragActive ? 'var(--oasis-accent-text)' : 'var(--oasis-accent)',
          }}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      {/* Scroll right button */}
      <button
        type="button"
        disabled={!canScrollRight}
        onClick={() => scrollStrip(240)}
        title="Прокрутить вкладки вправо"
        aria-label="Прокрутить вкладки вправо"
        className="flex h-7 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md transition-opacity disabled:cursor-default disabled:opacity-25"
        style={{ color: 'var(--oasis-text-muted)' }}
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </button>



      {/* Right controls */}
      <div className="flex shrink-0 items-center gap-1 pl-0.5">
        <button
          type="button"
          onClick={onToggleAllTabs}
          title="Все вкладки, память и пакетное открытие"
          className="flex h-[26px] cursor-pointer items-center gap-1 rounded-lg border px-1.5 text-[11px] font-medium tabular-nums transition-colors"
          style={{
            background: allTabsOpen ? 'var(--oasis-accent-soft)' : 'transparent',
            borderColor: allTabsOpen ? 'var(--oasis-accent)' : 'var(--oasis-border)',
            color: allTabsOpen ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          <span>{tabs.length}</span>
          <ChevronDown className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={onToggleThemePopover}
          title="Темы Opera GX / Яндекс и свой цвет"
          aria-label="Быстрый выбор темы"
          className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-lg border transition-colors"
          style={{
            background: themePopoverOpen ? 'var(--oasis-accent-soft)' : 'transparent',
            borderColor: themePopoverOpen ? 'var(--oasis-accent)' : 'var(--oasis-border)',
            color: themePopoverOpen ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          <Palette className="h-3.5 w-3.5" />
        </button>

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
          <span className="hidden lg:inline">Фокус</span>
        </button>

        <button
          type="button"
          onClick={onToggleGameMode}
          title="Игровой режим и GX ОЗУ"
          className="flex h-[26px] cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors"
          style={{
            background: gameModeActive ? 'var(--oasis-accent-soft)' : 'transparent',
            borderColor: gameModeActive ? 'var(--oasis-accent)' : 'var(--oasis-border)',
            color: gameModeActive ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
          }}
        >
          <Gamepad2 className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Игра</span>
        </button>
      </div>

      {/* Tab context menu */}
      {contextMenu && contextTab && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setContextMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu(null);
          }}
        >
          <div
            className="oasis-fade-in fixed min-w-[228px] rounded-xl border p-1 text-xs"
            style={{
              left: `${Math.max(8, contextMenu.x)}px`,
              top: `${Math.max(8, contextMenu.y)}px`,
              background: 'var(--oasis-surface-solid)',
              borderColor: 'var(--oasis-border-strong)',
              boxShadow: 'var(--oasis-shadow)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <ContextMenuItem
              icon={Plus}
              label="Новая вкладка справа"
              onClick={() => {
                onCreateTabAfter(contextTab.id);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={Copy}
              label="Дублировать вкладку"
              shortcut="Ctrl+Shift+K"
              onClick={() => {
                onDuplicateTab(contextTab.id);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={contextTab.pinned ? PinOff : Pin}
              label={contextTab.pinned ? 'Открепить' : 'Закрепить'}
              onClick={() => {
                onTogglePinTab(contextTab.id);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={contextTab.muted ? Volume2 : VolumeX}
              label={contextTab.muted ? 'Включить звук' : 'Выключить звук'}
              onClick={() => {
                onToggleMuteTab(contextTab.id);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={Moon}
              label="Усыпить вкладку (ОЗУ)"
              disabled={!canSuspendContext}
              onClick={() => {
                onSuspendTab(contextTab.id);
                setContextMenu(null);
              }}
            />

            <div className="my-1 h-px" style={{ background: 'var(--oasis-border)' }} />

            <ContextMenuItem
              icon={XCircle}
              label="Закрыть другие"
              disabled={!hasOtherTabs}
              onClick={() => {
                onCloseOtherTabs(contextTab.id);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={ChevronRight}
              label="Закрыть вкладки справа"
              disabled={!hasRightTabs}
              onClick={() => {
                onCloseTabsToRight(contextTab.id);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={RotateCcw}
              label="Вернуть закрытую"
              shortcut="Ctrl+Shift+T"
              onClick={() => {
                onReopenClosedTab();
                setContextMenu(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

interface ContextMenuItemProps {
  icon: typeof Plus;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
}

function ContextMenuItem({ icon: Icon, label, shortcut, disabled, onClick }: ContextMenuItemProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--oasis-accent-soft)] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
      style={{ color: 'var(--oasis-text)' }}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
      <span className="flex-1">{label}</span>
      {shortcut && (
        <span className="text-[10px] opacity-55">{shortcut}</span>
      )}
    </button>
  );
}
