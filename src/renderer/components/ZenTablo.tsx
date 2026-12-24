import {
  ArrowUpRight,
  CloudRain,
  GripVertical,
  Plus,
  Search,
  Trash2,
  Volume2,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import { SEARCH_ENGINES } from '../../shared/constants.ts';
import type { ModuleStatus } from '../../shared/module-contract.ts';
import type { SearchEngineId, TabloTile } from '../../shared/types.ts';
import { NATURE_SOUND_OPTIONS } from '../utils/nature-audio';
import type { NatureSoundId } from '../utils/nature-audio';

interface ZenTabloProps {
  searchEngine: SearchEngineId;
  tiles: TabloTile[];
  modules: ModuleStatus[];
  activeSound: NatureSoundId | null;
  soundVolume: number;
  onNavigate: (input: string) => void;
  onOpenInNewTab: (input: string, activate?: boolean) => void;
  onSaveTiles: (tiles: TabloTile[]) => void;
  onToggleSound: (soundId: NatureSoundId) => void;
  onChangeSoundVolume: (volume: number) => void;
  onOpenModules: () => void;
}

const TILE_COLORS = ['#4d7a64', '#3b6ea5', '#94633a', '#4f5d75', '#8a566b', '#52796f'];

function getGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Доброе утро';
  if (hour >= 12 && hour < 18) return 'Спокойного дня';
  if (hour >= 18 && hour < 23) return 'Тихого вечера';
  return 'Доброй ночи';
}

function getSoundIcon(id: NatureSoundId) {
  switch (id) {
    case 'rain':
      return CloudRain;
    case 'wind':
      return Wind;
    case 'stream':
      return Waves;
    default:
      return Volume2;
  }
}

function getTileFavicon(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + '/favicon.ico';
  } catch {
    return null;
  }
}

function TileIcon({ tile }: { tile: TabloTile }) {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const letter = (tile.iconText || tile.title.slice(0, 2)).slice(0, 2).toUpperCase();
  const favicon = getTileFavicon(tile.url);
  if (!favicon || faviconFailed) {
    return (
      <span
        className="flex h-11 w-11 items-center justify-center rounded-xl text-sm font-semibold text-white shadow-sm"
        style={{ background: tile.color || 'var(--oasis-accent)' }}
      >
        {letter}
      </span>
    );
  }
  return (
    <span
      className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border animate-none"
      style={{
        background: '#ffffff',
        borderColor: 'var(--oasis-border)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.10)',
      }}
    >
      <img
        src={favicon}
        alt=""
        draggable={false}
        loading="lazy"
        onError={() => setFaviconFailed(true)}
        className="h-6 w-6 object-contain"
      />
    </span>
  );
}

export function ZenTablo({
  searchEngine,
  tiles,
  modules,
  activeSound,
  soundVolume,
  onNavigate,
  onOpenInNewTab,
  onSaveTiles,
  onToggleSound,
  onChangeSoundVolume,
  onOpenModules,
}: ZenTabloProps) {
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [addingTile, setAddingTile] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [dragOverTileId, setDragOverTileId] = useState<string | null>(null);
  const dragSourceRef = useRef<string | null>(null);

  const handleTileDragStart = (event: DragEvent<HTMLDivElement>, tile: TabloTile): void => {
    event.dataTransfer.setData('text/plain', tile.url);
    event.dataTransfer.setData('application/x-oasis-link', tile.url);
    event.dataTransfer.effectAllowed = 'copyMove';
    dragSourceRef.current = tile.id;
  };

  const handleTileDragEnd = (): void => {
    dragSourceRef.current = null;
    setDragOverTileId(null);
  };

  const handleTileDragOver = (event: DragEvent<HTMLDivElement>, tileId: string): void => {
    const sourceId = dragSourceRef.current;
    if (!sourceId || sourceId === tileId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverTileId !== tileId) setDragOverTileId(tileId);
  };

  const handleTileDrop = (event: DragEvent<HTMLDivElement>, targetId: string): void => {
    event.preventDefault();
    event.stopPropagation();
    const sourceId = dragSourceRef.current;
    dragSourceRef.current = null;
    setDragOverTileId(null);
    if (!sourceId || sourceId === targetId) return;
    const fromIndex = tiles.findIndex((t) => t.id === sourceId);
    const toIndex = tiles.findIndex((t) => t.id === targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    const next = [...tiles];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    onSaveTiles(next);
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentEngine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.yandex;
  const timeText = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const dateText = now.toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const handleSearch = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }
    onNavigate(trimmed);
    setQuery('');
  };

  const handleAddTile = (event: FormEvent): void => {
    event.preventDefault();
    const title = newTitle.trim();
    let url = newUrl.trim();
    if (!url) {
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    const label = title || url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
    const iconText = label.slice(0, 2).toUpperCase();
    const color = TILE_COLORS[tiles.length % TILE_COLORS.length];
    const next: TabloTile[] = [
      ...tiles,
      {
        id: `tile-${Date.now()}`,
        title: label,
        url,
        color,
        iconText,
      },
    ];
    onSaveTiles(next);
    setNewTitle('');
    setNewUrl('');
    setAddingTile(false);
  };

  const handleRemoveTile = (id: string): void => {
    onSaveTiles(tiles.filter((t) => t.id !== id));
  };

  const activeModules = modules.filter((m) => m.active);

  return (
    <div className="oasis-ambient-bg oasis-scroll flex h-full w-full flex-col items-center overflow-y-auto px-6 py-10">
      <div className="oasis-fade-in flex w-full max-w-[780px] flex-1 flex-col items-center justify-center gap-7">
        {/* Greeting & clock */}
        <div className="flex flex-col items-center gap-1.5 text-center">
          <div
            className="text-5xl font-light tracking-tight tabular-nums sm:text-6xl"
            style={{ color: 'var(--oasis-text)' }}
          >
            {timeText}
          </div>
          <div className="text-sm font-medium capitalize" style={{ color: 'var(--oasis-text-muted)' }}>
            {dateText}
          </div>
          <div className="mt-1 text-base font-medium" style={{ color: 'var(--oasis-accent)' }}>
            {getGreeting(now.getHours())} · без рекламы и лишнего шума
          </div>
        </div>

        {/* Centered search bar */}
        <form
          onSubmit={handleSearch}
          className="flex h-12 w-full max-w-[580px] items-center gap-3 rounded-2xl border px-4 transition-all"
          style={{
            background: 'var(--oasis-surface)',
            borderColor: 'var(--oasis-border-strong)',
            boxShadow: 'var(--oasis-shadow)',
            backdropFilter: 'blur(12px)',
          }}
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            {currentEngine.shortLabel}
          </span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if ((e.altKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                const trimmed = query.trim();
                if (trimmed) {
                  onOpenInNewTab(trimmed, true);
                  setQuery('');
                }
              }
            }}
            placeholder={`Поиск в ${currentEngine.label} или адрес сайта… (Alt+Enter — в новой вкладке)`}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:opacity-60"
            style={{ color: 'var(--oasis-text)' }}
          />
          <button
            type="submit"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors"
            style={{
              background: 'var(--oasis-accent)',
              color: 'var(--oasis-accent-text)',
            }}
            title="Найти"
          >
            <Search className="h-4 w-4" />
          </button>
        </form>

        {/* Editable speed dial tiles */}
        <div className="w-full max-w-[680px]">
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {tiles.map((tile) => {
              const isDropTarget = dragOverTileId === tile.id;
              return (
              <div
                key={tile.id}
                draggable
                onDragStart={(e) => handleTileDragStart(e, tile)}
                onDragEnd={handleTileDragEnd}
                onDragOver={(e) => handleTileDragOver(e, tile.id)}
                onDrop={(e) => handleTileDrop(e, tile.id)}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    onOpenInNewTab(tile.url, false);
                  } else {
                    onNavigate(tile.url);
                  }
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onOpenInNewTab(tile.url, false);
                  }
                }}
                title={`${tile.title} — Ctrl+клик — в фоновой вкладке; перетащите на вкладку`}
                className="group relative flex cursor-pointer flex-col items-center gap-2 rounded-2xl border p-3.5 transition-all hover:-translate-y-0.5"
                style={{
                  background: 'linear-gradient(160deg, var(--oasis-surface) 0%, color-mix(in srgb, var(--oasis-accent) 8%, var(--oasis-surface)) 100%)',
                  borderColor: isDropTarget ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                  boxShadow: isDropTarget
                    ? '0 0 0 2px var(--oasis-accent-soft), 0 10px 28px rgba(0,0,0,0.16)'
                    : '0 2px 10px rgba(0,0,0,0.05)',
                  transform: isDropTarget ? 'scale(1.04)' : undefined,
                  backdropFilter: 'blur(8px)',
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenInNewTab(tile.url, false);
                  }}
                  title="Открыть в новой фоновой вкладке"
                  aria-label="Открыть в новой фоновой вкладке"
                  className="absolute top-1.5 left-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-85 hover:opacity-100"
                  style={{
                    background: 'var(--oasis-surface-hover)',
                    color: 'var(--oasis-accent)',
                  }}
                >
                  <ArrowUpRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveTile(tile.id);
                  }}
                  title="Удалить плитку"
                  className="absolute top-1.5 right-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-80"
                  style={{
                    background: 'var(--oasis-surface-hover)',
                    color: 'var(--oasis-text-muted)',
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <TileIcon tile={tile} />
                <span
                  className="pointer-events-none absolute bottom-1 right-1 flex h-4 w-4 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-45"
                  style={{ color: 'var(--oasis-text-subtle)' }}
                  aria-hidden="true"
                >
                  <GripVertical className="h-3 w-3" />
                </span>
                <span
                  className="w-full truncate text-center text-xs font-medium"
                  style={{ color: 'var(--oasis-text)' }}
                >
                  {tile.title}
                </span>
              </div>
            );
            })}

            <button
              type="button"
              onClick={() => setAddingTile(true)}
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-3.5 transition-colors"
              style={{
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text-muted)',
                background: 'transparent',
              }}
              title="Добавить сайт на Табло"
            >
              <span
                className="flex h-11 w-11 items-center justify-center rounded-xl"
                style={{ background: 'var(--oasis-accent-soft)', color: 'var(--oasis-accent)' }}
              >
                <Plus className="h-5 w-5" />
              </span>
              <span className="text-xs font-medium">Добавить</span>
            </button>
          </div>

          {addingTile && (
            <form
              onSubmit={handleAddTile}
              className="oasis-fade-in mt-3 flex flex-wrap items-center gap-2 rounded-2xl border p-3"
              style={{
                background: 'var(--oasis-surface-solid)',
                borderColor: 'var(--oasis-border-strong)',
              }}
            >
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Название (например, Хабр)"
                className="h-8 min-w-[140px] flex-1 rounded-lg border px-2.5 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
              <input
                type="text"
                required
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="Адрес (habr.com)"
                className="h-8 min-w-[180px] flex-1 rounded-lg border px-2.5 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
              <button
                type="submit"
                className="h-8 cursor-pointer rounded-lg px-3 text-xs font-medium"
                style={{
                  background: 'var(--oasis-accent)',
                  color: 'var(--oasis-accent-text)',
                }}
              >
                Сохранить
              </button>
              <button
                type="button"
                onClick={() => setAddingTile(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--oasis-text-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>

        {/* Nature sounds bar */}
        <div
          className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border px-3.5 py-2"
          style={{
            background: 'var(--oasis-surface)',
            borderColor: 'var(--oasis-border)',
          }}
        >
          <span className="mr-1 text-[11px] font-medium" style={{ color: 'var(--oasis-text-subtle)' }}>
            Звуки природы:
          </span>
          {NATURE_SOUND_OPTIONS.map((sound) => {
            const Icon = getSoundIcon(sound.id);
            const active = activeSound === sound.id;
            return (
              <button
                key={sound.id}
                type="button"
                onClick={() => onToggleSound(sound.id)}
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors"
                style={{
                  background: active ? 'var(--oasis-accent-soft)' : 'transparent',
                  borderColor: active ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                  color: active ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{sound.label}</span>
              </button>
            );
          })}

          <div className="ml-1 flex items-center gap-1.5">
            <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--oasis-text-subtle)' }} />
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(soundVolume * 100)}
              onChange={(e) => onChangeSoundVolume(Number(e.target.value) / 100)}
              className="h-1 w-20 cursor-pointer accent-[var(--oasis-accent)]"
              title="Громкость звуков природы"
            />
          </div>
        </div>

        {/* Active modules summary */}
        <button
          type="button"
          onClick={onOpenModules}
          className="flex cursor-pointer flex-wrap items-center justify-center gap-2 rounded-full border px-3 py-1.5 text-[11px] transition-colors"
          style={{
            borderColor: 'var(--oasis-border)',
            background: 'var(--oasis-surface)',
            color: 'var(--oasis-text-muted)',
          }}
        >
          <span>
            Активные модули: <strong style={{ color: 'var(--oasis-text)' }}>{activeModules.length}</strong> / {modules.length}
          </span>
          {activeModules.map((mod) => (
            <span
              key={mod.id}
              className="rounded-full px-2 py-0.5 font-medium"
              style={{
                background: 'var(--oasis-accent-soft)',
                color: 'var(--oasis-accent)',
              }}
            >
              {mod.id}
            </span>
          ))}
        </button>
      </div>
    </div>
  );
}
