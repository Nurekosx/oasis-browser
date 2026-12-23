import {
  CopyMinus,
  Cpu,
  ExternalLink,
  Leaf,
  Loader2,
  Moon,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { TABLO_URL } from '../../shared/constants.ts';
import type { ResourceStats } from '../../shared/host-contracts.ts';
import type { TabState } from '../../shared/types.ts';

interface AllTabsPopoverProps {
  tabs: TabState[];
  stats: ResourceStats | null;
  onActivateTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onReopenClosed: () => Promise<void>;
  onCloseDuplicates: () => Promise<number>;
  onSuspendBackground: () => Promise<number>;
  onClearCache: () => Promise<void>;
  onOpenMany: (urls: string[]) => Promise<void>;
  onClose: () => void;
}

export function AllTabsPopover({
  tabs,
  stats,
  onActivateTab,
  onCloseTab,
  onReopenClosed,
  onCloseDuplicates,
  onSuspendBackground,
  onClearCache,
  onOpenMany,
  onClose,
}: AllTabsPopoverProps) {
  const [query, setQuery] = useState('');
  const [batchText, setBatchText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const filteredTabs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return tabs;
    }
    return tabs.filter(
      (tab) =>
        tab.title.toLowerCase().includes(q) ||
        tab.url.toLowerCase().includes(q),
    );
  }, [query, tabs]);

  const flashNotice = (text: string): void => {
    setNotice(text);
    window.setTimeout(() => {
      setNotice((prev) => (prev === text ? null : prev));
    }, 2400);
  };

  const runAction = async (fn: () => Promise<string>): Promise<void> => {
    setBusy(true);
    try {
      const message = await fn();
      if (message) {
        flashNotice(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenBatch = async (): Promise<void> => {
    const lines = batchText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length === 0) {
      return;
    }
    setBusy(true);
    try {
      await onOpenMany(lines);
      setBatchText('');
      flashNotice(`Открыто вкладок: ${lines.length}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end pt-[42px] pr-3"
      style={{ background: 'rgba(10, 12, 16, 0.28)' }}
      onClick={onClose}
    >
      <div
        className="oasis-fade-in flex max-h-[82vh] w-[390px] flex-col overflow-hidden rounded-2xl border"
        style={{
          background: 'var(--oasis-surface-solid)',
          borderColor: 'var(--oasis-border-strong)',
          boxShadow: 'var(--oasis-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-2.5"
          style={{ borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4" style={{ color: 'var(--oasis-accent)' }} />
            <span className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Все вкладки и ОЗУ ({tabs.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--oasis-text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Resource stats strip */}
        {stats && (
          <div
            className="grid grid-cols-3 gap-2 border-b px-3.5 py-2.5 text-center"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div>
              <div className="text-sm font-semibold tabular-nums" style={{ color: 'var(--oasis-accent)' }}>
                {stats.rssMb} МБ
              </div>
              <div className="text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                Память (RSS)
              </div>
            </div>
            <div>
              <div className="text-sm font-semibold tabular-nums" style={{ color: 'var(--oasis-text)' }}>
                {stats.activeViews}
              </div>
              <div className="text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                Активных вью
              </div>
            </div>
            <div>
              <div className="text-sm font-semibold tabular-nums" style={{ color: 'var(--oasis-text)' }}>
                {stats.suspendedTabs}
              </div>
              <div className="text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                Усыплено
              </div>
            </div>
          </div>
        )}

        {/* Quick actions */}
        <div
          className="grid grid-cols-2 gap-1.5 border-b p-3"
          style={{ borderColor: 'var(--oasis-border)' }}
        >
          <button
            type="button"
            disabled={busy || (stats !== null && stats.closedCount === 0)}
            onClick={() =>
              void runAction(async () => {
                await onReopenClosed();
                return 'Вкладка возвращена';
              })
            }
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors disabled:cursor-default disabled:opacity-45"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
            <span className="truncate">Вернуть ({stats?.closedCount ?? 0})</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                const removed = await onCloseDuplicates();
                return removed > 0 ? `Закрыто дубликатов: ${removed}` : 'Дубликатов нет';
              })
            }
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors disabled:cursor-default disabled:opacity-45"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <CopyMinus className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
            <span className="truncate">Закрыть дубликаты</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                const count = await onSuspendBackground();
                return count > 0 ? `Усыплено вкладок: ${count}` : 'Нет фоновых вью';
              })
            }
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors disabled:cursor-default disabled:opacity-45"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <Moon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
            <span className="truncate">Усыпить фоновые</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                await onClearCache();
                return 'Кэш очищен';
              })
            }
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors disabled:cursor-default disabled:opacity-45"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
            <span className="truncate">Очистить кэш</span>
          </button>
        </div>

        {notice && (
          <div
            className="mx-3 mt-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            {notice}
          </div>
        )}

        {/* Search */}
        <div className="px-3 pt-2.5 pb-1.5">
          <div
            className="flex h-8 items-center gap-2 rounded-lg border px-2.5"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-text-subtle)' }} />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по открытым вкладкам…"
              className="h-full min-w-0 flex-1 bg-transparent text-xs outline-none"
              style={{ color: 'var(--oasis-text)' }}
            />
          </div>
        </div>

        {/* Open tabs list */}
        <div className="oasis-scroll max-h-[240px] flex-1 overflow-y-auto px-2 pb-2">
          {filteredTabs.length === 0 ? (
            <div className="py-5 text-center text-xs" style={{ color: 'var(--oasis-text-subtle)' }}>
              Ничего не найдено
            </div>
          ) : (
            filteredTabs.map((tab) => {
              const isTablo = tab.url === TABLO_URL;
              return (
                <div
                  key={tab.id}
                  onClick={() => {
                    onActivateTab(tab.id);
                    onClose();
                  }}
                  className="group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors"
                  style={{
                    background: tab.active ? 'var(--oasis-accent-soft)' : 'transparent',
                    color: tab.active ? 'var(--oasis-text)' : 'var(--oasis-text-muted)',
                  }}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {tab.loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--oasis-accent)' }} />
                    ) : tab.suspended ? (
                      <Moon className="h-3.5 w-3.5 opacity-70" />
                    ) : tab.favicon && !isTablo ? (
                      <img src={tab.favicon} alt="" className="h-3.5 w-3.5 rounded-sm object-contain" />
                    ) : (
                      <Leaf className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium">{tab.title || 'Новая вкладка'}</div>
                    <div className="truncate text-[10px] opacity-65">
                      {isTablo ? 'Табло Оазиса' : tab.url}
                    </div>
                  </div>

                  {(tab.audible || tab.muted) && (
                    <span className="shrink-0 opacity-80" style={{ color: 'var(--oasis-accent)' }}>
                      {tab.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    </span>
                  )}

                  {!tab.pinned && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      title="Закрыть вкладку"
                      className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-55 hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Batch open */}
        <div
          className="space-y-2 border-t p-3"
          style={{
            background: 'var(--oasis-surface)',
            borderColor: 'var(--oasis-border)',
          }}
        >
          <div className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
            Открыть сразу несколько вкладок
          </div>
          <textarea
            rows={3}
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            placeholder={'habr.com\ngithub.com\nya.ru\n(по одному адресу на строку)'}
            className="oasis-scroll w-full resize-none rounded-lg border p-2 text-[11px] outline-none"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          />
          <button
            type="button"
            disabled={busy || !batchText.trim()}
            onClick={() => void handleOpenBatch()}
            className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-opacity disabled:cursor-default disabled:opacity-45"
            style={{
              background: 'var(--oasis-accent)',
              color: 'var(--oasis-accent-text)',
            }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Открыть все</span>
          </button>
        </div>
      </div>
    </div>
  );
}
