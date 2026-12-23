import {
  Bookmark,
  Clock,
  Download,
  ExternalLink,
  FolderOpen,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  DownloadItemState,
  HistoryEntry,
} from '../../shared/host-contracts.ts';

export type LibraryTabId = 'bookmarks' | 'history' | 'downloads';

interface LibraryModalProps {
  activeTab: LibraryTabId;
  bookmarks: BookmarkItem[];
  history: HistoryEntry[];
  downloads: DownloadItemState[];
  onSelectTab: (tab: LibraryTabId) => void;
  onOpenUrl: (url: string) => void;
  onRemoveBookmark: (item: BookmarkItem) => void;
  onClearHistory: () => void;
  onOpenDownloadFolder: (filePath?: string) => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function LibraryModal({
  activeTab,
  bookmarks,
  history,
  downloads,
  onSelectTab,
  onOpenUrl,
  onRemoveBookmark,
  onClearHistory,
  onOpenDownloadFolder,
  onClose,
}: LibraryModalProps) {
  const tabs: Array<{ id: LibraryTabId; label: string; icon: typeof Bookmark; count: number }> = [
    { id: 'bookmarks', label: 'Закладки', icon: Bookmark, count: bookmarks.length },
    { id: 'history', label: 'История', icon: Clock, count: history.length },
    { id: 'downloads', label: 'Загрузки', icon: Download, count: downloads.length },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: 'rgba(12, 18, 16, 0.42)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="oasis-fade-in flex max-h-[82vh] w-full max-w-[660px] flex-col overflow-hidden rounded-2xl border"
        style={{
          background: 'var(--oasis-surface-solid)',
          borderColor: 'var(--oasis-border-strong)',
          boxShadow: 'var(--oasis-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-1">
            {tabs.map(({ id, label, icon: Icon, count }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors"
                  style={{
                    background: selected ? 'var(--oasis-accent-soft)' : 'transparent',
                    color: selected ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                  <span className="opacity-65">{count}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--oasis-text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="oasis-scroll flex-1 overflow-y-auto p-4">
          {activeTab === 'bookmarks' && (
            <div className="space-y-2">
              {bookmarks.length === 0 ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--oasis-text-subtle)' }}>
                  Закладок пока нет — нажмите на звёздочку в адресной строке.
                </div>
              ) : (
                bookmarks.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                    style={{
                      background: 'var(--oasis-surface)',
                      borderColor: 'var(--oasis-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onOpenUrl(item.url);
                        onClose();
                      }}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <div className="truncate text-xs font-medium" style={{ color: 'var(--oasis-text)' }}>
                        {item.title}
                      </div>
                      <div className="truncate text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                        {item.url}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveBookmark(item)}
                      title="Удалить закладку"
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
                      style={{ color: 'var(--oasis-text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-2">
              <div className="mb-2 flex justify-end">
                <button
                  type="button"
                  disabled={history.length === 0}
                  onClick={onClearHistory}
                  className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-40"
                  style={{
                    borderColor: 'var(--oasis-border)',
                    color: 'var(--oasis-danger)',
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Очистить историю</span>
                </button>
              </div>
              {history.length === 0 ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--oasis-text-subtle)' }}>
                  История посещений пуста.
                </div>
              ) : (
                history.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      onOpenUrl(entry.url);
                      onClose();
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left transition-colors"
                    style={{
                      background: 'var(--oasis-surface)',
                      borderColor: 'var(--oasis-border)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium" style={{ color: 'var(--oasis-text)' }}>
                        {entry.title}
                      </div>
                      <div className="truncate text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                        {entry.url}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--oasis-text-subtle)' }}>
                      {new Date(entry.visitedAt).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}

          {activeTab === 'downloads' && (
            <div className="space-y-2">
              <div className="mb-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => onOpenDownloadFolder()}
                  className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--oasis-border)',
                    color: 'var(--oasis-text-muted)',
                  }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Открыть папку «Загрузки»</span>
                </button>
              </div>
              {downloads.length === 0 ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--oasis-text-subtle)' }}>
                  Загруженных файлов пока нет.
                </div>
              ) : (
                downloads.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                    style={{
                      background: 'var(--oasis-surface)',
                      borderColor: 'var(--oasis-border)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium" style={{ color: 'var(--oasis-text)' }}>
                        {item.filename}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                        {formatBytes(item.receivedBytes)}
                        {item.totalBytes > 0 ? ` / ${formatBytes(item.totalBytes)}` : ''} ·{' '}
                        {item.status === 'completed'
                          ? 'Завершено'
                          : item.status === 'progressing'
                            ? 'Загрузка…'
                            : item.status === 'cancelled'
                              ? 'Отменено'
                              : 'Прервано'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDownloadFolder(item.savePath)}
                      title="Показать в папке"
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
                      style={{ color: 'var(--oasis-text-muted)' }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
