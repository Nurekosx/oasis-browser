import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Wand2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OASIS_IPC } from '../../../shared/ipc-channels.ts';

// Буфер обмена с копируемым секретом очищается только если он остался нашим.
const CLIPBOARD_CLEAR_DELAY_MS = 15_000;
// Раскрытый пароль скрывается автоматически, чтобы не оставался в DOM.
const REVEAL_AUTO_HIDE_MS = 10_000;

interface VaultStatusDto {
  exists: boolean;
  unlocked: boolean;
  deviceBound: boolean;
  entryCount: number;
  lastUnlockedAt: number | null;
  vaultPath: string;
  activeTabOrigin: string | null;
}

interface VaultEntrySummaryDto {
  id: string;
  title: string;
  origin: string;
  username: string;
  hasNotes: boolean;
  createdAt: number;
  updatedAt: number;
}

interface VaultEntryFullDto extends VaultEntrySummaryDto {
  password: string;
  notes?: string;
}

interface TabSnapshot {
  url?: string;
  active?: boolean;
}

function extractExactOrigin(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.origin === 'null') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isOriginExact(tabOrigin: string | null, entryOrigin: string): boolean {
  if (!tabOrigin) {
    return false;
  }
  const normalizedTab = extractExactOrigin(tabOrigin);
  const normalizedEntry = extractExactOrigin(entryOrigin);
  return Boolean(normalizedTab && normalizedEntry && normalizedTab === normalizedEntry);
}

function formatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const marker = 'Error invoking remote method';
  if (raw.includes(marker)) {
    const parts = raw.split(': ');
    return parts.slice(2).join(': ') || raw;
  }
  return raw;
}

export function VaultSidebarPanel() {
  const [status, setStatus] = useState<VaultStatusDto | null>(null);
  const [activeOrigin, setActiveOrigin] = useState<string | null>(null);
  const [entries, setEntries] = useState<VaultEntrySummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Setup / Unlock
  const [masterPassword, setMasterPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showMaster, setShowMaster] = useState(false);
  const [deviceBound, setDeviceBound] = useState(true);

  // Search & UI modes
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Защита от утечек: таймеры очистки буфера обмена и скрытия раскрытых паролей.
  const clipboardTimerRef = useRef<number | null>(null);
  const revealTimersRef = useRef<Record<string, number>>({});

  // Add entry form
  const [newTitle, setNewTitle] = useState('');
  const [newOrigin, setNewOrigin] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Generator state
  const [genLength, setGenLength] = useState(20);
  const [genUpper, setGenUpper] = useState(true);
  const [genLower, setGenLower] = useState(true);
  const [genDigits, setGenDigits] = useState(true);
  const [genSymbols, setGenSymbols] = useState(true);
  const [generatedPassword, setGeneratedPassword] = useState('');

  const showTransientNotice = useCallback((text: string) => {
    setNotice(text);
    setTimeout(() => {
      setNotice((current) => (current === text ? null : current));
    }, 2600);
  }, []);

  const refreshEntries = useCallback(async (query?: string) => {
    const list = await window.oasis.invoke<VaultEntrySummaryDto[]>(
      OASIS_IPC.vault.list,
      query ?? '',
    );
    setEntries(Array.isArray(list) ? list : []);
  }, []);

  const refreshStatusAndTab = useCallback(async () => {
    try {
      const [vaultStatus, tabs] = await Promise.all([
        window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.getStatus),
        window.oasis.invoke<TabSnapshot[]>(OASIS_IPC.tabs.list).catch(() => []),
      ]);
      setStatus(vaultStatus);
      const activeTab = Array.isArray(tabs) ? tabs.find((t) => t.active) : undefined;
      const tabOrigin = extractExactOrigin(activeTab?.url) ?? vaultStatus.activeTabOrigin;
      setActiveOrigin(tabOrigin);
      setError(null);

      if (vaultStatus.unlocked) {
        await refreshEntries();
      } else {
        setEntries([]);
        setRevealedPasswords({});
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [refreshEntries]);

  useEffect(() => {
    void refreshStatusAndTab();

    const offVault = window.oasis.on(OASIS_IPC.vault.getStatus, (payload) => {
      const next = payload as VaultStatusDto | undefined;
      if (!next) {
        return;
      }
      setStatus(next);
      if (next.activeTabOrigin !== undefined) {
        setActiveOrigin(next.activeTabOrigin);
      }
      if (!next.unlocked) {
        setEntries([]);
        setRevealedPasswords({});
        setShowAddForm(false);
      }
    });

    const offTabs = window.oasis.on(OASIS_IPC.tabs.changed, (payload) => {
      if (Array.isArray(payload)) {
        const activeTab = (payload as TabSnapshot[]).find((t) => t.active);
        setActiveOrigin(extractExactOrigin(activeTab?.url));
      }
    });

    const offNav = window.oasis.on(OASIS_IPC.nav.stateChanged, (payload) => {
      const url = (payload as { url?: string } | undefined)?.url;
      if (typeof url === 'string') {
        setActiveOrigin(extractExactOrigin(url));
      }
    });

    return () => {
      offVault();
      offTabs();
      offNav();
    };
  }, [refreshStatusAndTab]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? entries.filter(
          (entry) =>
            entry.title.toLowerCase().includes(q) ||
            entry.origin.toLowerCase().includes(q) ||
            entry.username.toLowerCase().includes(q),
        )
      : entries;

    return [...list].sort((a, b) => {
      const aMatch = isOriginExact(activeOrigin, a.origin) ? 1 : 0;
      const bMatch = isOriginExact(activeOrigin, b.origin) ? 1 : 0;
      if (aMatch !== bMatch) {
        return bMatch - aMatch;
      }
      return a.title.localeCompare(b.title, 'ru');
    });
  }, [entries, searchQuery, activeOrigin]);

  const clearClipboardTimer = useCallback(() => {
    if (clipboardTimerRef.current) {
      window.clearTimeout(clipboardTimerRef.current);
      clipboardTimerRef.current = null;
    }
  }, []);

  const clearRevealTimer = useCallback((id: string) => {
    const handle = revealTimersRef.current[id];
    if (handle) {
      window.clearTimeout(handle);
      delete revealTimersRef.current[id];
    }
  }, []);

  const clearAllSecurityTimers = useCallback(() => {
    clearClipboardTimer();
    for (const id of Object.keys(revealTimersRef.current)) {
      window.clearTimeout(revealTimersRef.current[id]);
      delete revealTimersRef.current[id];
    }
  }, [clearClipboardTimer]);

  const scheduleClipboardClear = useCallback(
    (secret: string) => {
      clearClipboardTimer();
      clipboardTimerRef.current = window.setTimeout(() => {
        clipboardTimerRef.current = null;
        void (async () => {
          try {
            const current = await navigator.clipboard.readText();
            // Чистим только если буфер всё ещё содержит наш секрет — не трогаем чужой контент.
            if (current === secret) {
              await navigator.clipboard.writeText('');
            }
          } catch {
            // Буфер обмена недоступен — оставляем как есть.
          }
        })();
      }, CLIPBOARD_CLEAR_DELAY_MS);
    },
    [clearClipboardTimer],
  );

  const scheduleRevealHide = useCallback(
    (id: string) => {
      clearRevealTimer(id);
      revealTimersRef.current[id] = window.setTimeout(() => {
        delete revealTimersRef.current[id];
        setRevealedPasswords((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, REVEAL_AUTO_HIDE_MS);
    },
    [clearRevealTimer],
  );

  // Очищаем таймеры при размонтировании (закрытие вкладки/окна секции).
  useEffect(() => () => clearAllSecurityTimers(), [clearAllSecurityTimers]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
      scheduleClipboardClear(text);
    } catch {
      setError('Не удалось скопировать в буфер обмена');
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (masterPassword.length < 8) {
      setError('Мастер-пароль должен быть не короче 8 символов');
      return;
    }
    if (masterPassword !== confirmPassword) {
      setError('Пароли не совпадают');
      return;
    }

    setBusy(true);
    try {
      const nextStatus = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.setup, {
        masterPassword,
        deviceBound,
      });
      setStatus(nextStatus);
      setMasterPassword('');
      setConfirmPassword('');
      await refreshEntries();
      showTransientNotice('Сейф vault.oasis.enc создан');
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!masterPassword) {
      setError('Введите мастер-пароль');
      return;
    }

    setBusy(true);
    try {
      const nextStatus = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.unlock, {
        masterPassword,
      });
      setStatus(nextStatus);
      setMasterPassword('');
      await refreshEntries();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    setBusy(true);
    setError(null);
    try {
      const nextStatus = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.lock);
      setStatus(nextStatus);
      setEntries([]);
      setRevealedPasswords({});
      clearAllSecurityTimers();
      setShowAddForm(false);
      setSearchQuery('');
      setMasterPassword('');
      showTransientNotice('Сейф заблокирован, ключи затёрты');
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = async (applyToForm = false) => {
    setError(null);
    try {
      const pw = await window.oasis.invoke<string>(OASIS_IPC.vault.generatePassword, {
        length: genLength,
        uppercase: genUpper,
        lowercase: genLower,
        digits: genDigits,
        symbols: genSymbols,
      });
      setGeneratedPassword(pw);
      if (applyToForm) {
        setNewPassword(pw);
        setShowNewPassword(true);
      }
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalized = extractExactOrigin(newOrigin);
    if (!normalized) {
      setError('Укажите корректный origin с протоколом (например https://example.com)');
      return;
    }

    setBusy(true);
    try {
      await window.oasis.invoke(OASIS_IPC.vault.save, {
        title: newTitle.trim(),
        origin: normalized,
        username: newUsername.trim(),
        password: newPassword,
        notes: newNotes.trim() || undefined,
      });
      setNewTitle('');
      setNewOrigin('');
      setNewUsername('');
      setNewPassword('');
      setNewNotes('');
      setShowAddForm(false);
      await refreshEntries(searchQuery);
      const nextStatus = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.getStatus);
      setStatus(nextStatus);
      showTransientNotice('Запись сохранена (AES-256-GCM)');
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await window.oasis.invoke(OASIS_IPC.vault.delete, id);
      setConfirmDeleteId(null);
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await refreshEntries(searchQuery);
      const nextStatus = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.getStatus);
      setStatus(nextStatus);
      showTransientNotice('Запись удалена');
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRevealOrCopy = async (id: string, mode: 'reveal' | 'copy') => {
    setError(null);
    try {
      if (mode === 'reveal' && revealedPasswords[id]) {
        clearRevealTimer(id);
        setRevealedPasswords((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        return;
      }

      const full = await window.oasis.invoke<VaultEntryFullDto | null>(OASIS_IPC.vault.get, id);
      if (!full) {
        setError('Запись не найдена');
        return;
      }
      if (mode === 'reveal') {
        setRevealedPasswords((prev) => ({ ...prev, [id]: full.password }));
        scheduleRevealHide(id);
      } else {
        await copyText(`pw:${id}`, full.password);
        showTransientNotice('Пароль скопирован');
      }
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleAutofill = async (entry: VaultEntrySummaryDto) => {
    setError(null);
    if (!isOriginExact(activeOrigin, entry.origin)) {
      setError(`Заблокировано: активная вкладка не совпадает с ${entry.origin}`);
      return;
    }
    setBusy(true);
    try {
      await window.oasis.invoke(OASIS_IPC.vault.autofill, entry.id);
      showTransientNotice(`Заполнено на ${entry.origin}`);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border p-4 text-xs" style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text-muted)' }}>
        Загрузка сейфа паролей...
      </div>
    );
  }

  return (
    <div className="oasis-fade-in flex flex-col gap-3">
      {/* Header */}
      <div
        className="flex items-center justify-between gap-2 rounded-2xl border p-3"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'var(--oasis-accent-soft)', color: 'var(--oasis-accent)' }}
          >
            {status?.unlocked ? <Unlock className="h-4.5 w-4.5" /> : <Lock className="h-4.5 w-4.5" />}
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Сейф паролей
            </div>
            <div className="truncate text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
              {!status?.exists
                ? 'vault.oasis.enc не создан'
                : status.unlocked
                  ? `${status.entryCount} зап.`
                  : 'Заблокирован · ключи затёрты'}
            </div>
          </div>
        </div>

        {status?.unlocked && (
          <button
            type="button"
            onClick={() => void handleLock()}
            disabled={busy}
            title="Заблокировать сейф и затереть ключи в памяти"
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-[11px] font-medium transition-colors"
            style={{
              background: 'var(--oasis-danger-soft)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-danger)',
            }}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Закрыть</span>
          </button>
        )}
      </div>

      {/* Feedback */}
      {error && (
        <div
          className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
          style={{
            background: 'var(--oasis-danger-soft)',
            borderColor: 'var(--oasis-danger)',
            color: 'var(--oasis-danger)',
          }}
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          className="rounded-xl border px-3 py-2 text-[11px]"
          style={{
            background: 'var(--oasis-accent-soft)',
            borderColor: 'var(--oasis-border)',
            color: 'var(--oasis-accent)',
          }}
        >
          {notice}
        </div>
      )}

      {/* Setup view */}
      {status && !status.exists && (
        <form
          onSubmit={(e) => void handleSetup(e)}
          className="flex flex-col gap-3 rounded-2xl border p-3.5"
          style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-start gap-2 text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
            <span>
              Пароли хранятся в изолированном <code>vault.oasis.enc</code> (scrypt + AES-256-GCM), без Chromium Login Data. Мастер-пароль нельзя восстановить.
            </span>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--oasis-text-muted)' }}>
              Мастер-пароль (от 8 символов)
            </span>
            <div className="relative flex items-center">
              <input
                type={showMaster ? 'text' : 'password'}
                value={masterPassword}
                onChange={(e) => setMasterPassword(e.target.value)}
                placeholder="Придумайте стойкий пароль"
                className="w-full rounded-xl border px-3 py-2 pr-9 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowMaster((v) => !v)}
                className="absolute right-2 cursor-pointer p-1"
                style={{ color: 'var(--oasis-text-subtle)' }}
                title={showMaster ? 'Скрыть' : 'Показать'}
              >
                {showMaster ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--oasis-text-muted)' }}>
              Повторите мастер-пароль
            </span>
            <input
              type={showMaster ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Повторите пароль"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            />
          </label>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-[11px]" style={{ borderColor: 'var(--oasis-border)', color: 'var(--oasis-text-muted)' }}>
            <input
              type="checkbox"
              checked={deviceBound}
              onChange={(e) => setDeviceBound(e.target.checked)}
              className="mt-0.5 accent-[var(--oasis-accent)]"
            />
            <span>
              <strong style={{ color: 'var(--oasis-text)' }}>Привязать к этому устройству</strong>
              <br />
              Дополнительное HKDF-смешивание с ключом Windows DPAPI (защита от копирования файла на другой ПК).
            </span>
          </label>

          <button
            type="submit"
            disabled={busy}
            className="flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-60"
            style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Создать сейф</span>
          </button>
        </form>
      )}

      {/* Unlock view */}
      {status && status.exists && !status.unlocked && (
        <form
          onSubmit={(e) => void handleUnlock(e)}
          className="flex flex-col gap-3 rounded-2xl border p-3.5"
          style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
        >
          <div className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
            Введите мастер-пароль для расшифровки <code>vault.oasis.enc</code>
            {status.deviceBound ? ' (привязан к устройству DPAPI).' : '.'}
          </div>

          <div className="relative flex items-center">
            <input
              type={showMaster ? 'text' : 'password'}
              value={masterPassword}
              onChange={(e) => setMasterPassword(e.target.value)}
              placeholder="Мастер-пароль"
              autoFocus
              className="w-full rounded-xl border px-3 py-2 pr-9 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            />
            <button
              type="button"
              onClick={() => setShowMaster((v) => !v)}
              className="absolute right-2 cursor-pointer p-1"
              style={{ color: 'var(--oasis-text-subtle)' }}
              title={showMaster ? 'Скрыть' : 'Показать'}
            >
              {showMaster ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-60"
            style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
          >
            <Unlock className="h-3.5 w-3.5" />
            <span>Разблокировать</span>
          </button>
        </form>
      )}

      {/* Unlocked view */}
      {status?.unlocked && (
        <>
          {/* Active tab origin pill */}
          <div
            className="flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px]"
            style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text-muted)' }}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: activeOrigin ? 'var(--oasis-accent)' : 'var(--oasis-text-subtle)' }} />
            <span className="truncate">
              Вкладка:{' '}
              <strong style={{ color: activeOrigin ? 'var(--oasis-text)' : 'var(--oasis-text-subtle)' }}>
                {activeOrigin ?? 'нет http(s) origin'}
              </strong>
            </span>
          </div>

          {/* Search & quick actions */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex flex-1 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5" style={{ color: 'var(--oasis-text-subtle)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по сайту или логину"
                className="h-8 w-full rounded-xl border pl-8 pr-2.5 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddForm((v) => !v);
                if (!showAddForm && activeOrigin && !newOrigin) {
                  setNewOrigin(activeOrigin);
                }
              }}
              title="Добавить запись"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors"
              style={{
                background: showAddForm ? 'var(--oasis-accent)' : 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
                color: showAddForm ? 'var(--oasis-accent-text)' : 'var(--oasis-text)',
              }}
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !showGenerator;
                setShowGenerator(next);
                if (next && !generatedPassword) {
                  void handleGenerate(false);
                }
              }}
              title="Генератор стойких паролей"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors"
              style={{
                background: showGenerator ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
                color: showGenerator ? 'var(--oasis-accent)' : 'var(--oasis-text)',
              }}
            >
              <Wand2 className="h-4 w-4" />
            </button>
          </div>

          {/* Password Generator */}
          {showGenerator && (
            <div
              className="flex flex-col gap-2.5 rounded-2xl border p-3"
              style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
                <span>Генератор паролей</span>
                <span>{genLength} симв.</span>
              </div>

              <input
                type="range"
                min={12}
                max={64}
                value={genLength}
                onChange={(e) => setGenLength(Number(e.target.value))}
                className="w-full accent-[var(--oasis-accent)]"
              />

              <div className="grid grid-cols-2 gap-1.5 text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={genUpper} onChange={(e) => setGenUpper(e.target.checked)} className="accent-[var(--oasis-accent)]" />
                  <span>Заглавные (A-Z)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={genLower} onChange={(e) => setGenLower(e.target.checked)} className="accent-[var(--oasis-accent)]" />
                  <span>Строчные (a-z)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={genDigits} onChange={(e) => setGenDigits(e.target.checked)} className="accent-[var(--oasis-accent)]" />
                  <span>Цифры (0-9)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={genSymbols} onChange={(e) => setGenSymbols(e.target.checked)} className="accent-[var(--oasis-accent)]" />
                  <span>Символы (!@#)</span>
                </label>
              </div>

              <div
                className="flex items-center gap-1.5 rounded-xl border px-2.5 py-2"
                style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)' }}
              >
                <code className="min-w-0 flex-1 break-all font-mono text-[11px]" style={{ color: 'var(--oasis-text)' }}>
                  {generatedPassword || '—'}
                </code>
                <button
                  type="button"
                  onClick={() => void handleGenerate(false)}
                  title="Обновить"
                  className="cursor-pointer p-1"
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => generatedPassword && void copyText('gen', generatedPassword)}
                  title="Копировать"
                  className="cursor-pointer p-1"
                  style={{ color: 'var(--oasis-accent)' }}
                >
                  {copiedKey === 'gen' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          )}

          {/* Add Entry Form */}
          {showAddForm && (
            <form
              onSubmit={(e) => void handleSaveEntry(e)}
              className="flex flex-col gap-2 rounded-2xl border p-3"
              style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Новая запись
              </div>

              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Название (например, Банк)"
                required
                className="h-8 rounded-xl border px-2.5 text-xs outline-none"
                style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text)' }}
              />

              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={newOrigin}
                  onChange={(e) => setNewOrigin(e.target.value)}
                  placeholder="https://example.com"
                  required
                  className="h-8 min-w-0 flex-1 rounded-xl border px-2.5 text-xs outline-none"
                  style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text)' }}
                />
                {activeOrigin && (
                  <button
                    type="button"
                    onClick={() => setNewOrigin(activeOrigin)}
                    title="Взять origin активной вкладки"
                    className="h-8 shrink-0 cursor-pointer rounded-xl border px-2 text-[10px] font-medium"
                    style={{ background: 'var(--oasis-accent-soft)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-accent)' }}
                  >
                    Текущий
                  </button>
                )}
              </div>

              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Логин или email"
                required
                className="h-8 rounded-xl border px-2.5 text-xs outline-none"
                style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text)' }}
              />

              <div className="flex items-center gap-1">
                <div className="relative flex min-w-0 flex-1 items-center">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Пароль"
                    required
                    className="h-8 w-full rounded-xl border px-2.5 pr-8 text-xs outline-none"
                    style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-1.5 cursor-pointer p-1"
                    style={{ color: 'var(--oasis-text-subtle)' }}
                  >
                    {showNewPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleGenerate(true)}
                  title="Сгенерировать стойкий пароль"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border"
                  style={{ background: 'var(--oasis-accent-soft)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-accent)' }}
                >
                  <Wand2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Заметка (необязательно)"
                className="h-8 rounded-xl border px-2.5 text-xs outline-none"
                style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)', color: 'var(--oasis-text)' }}
              />

              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="h-8 cursor-pointer rounded-xl border px-3 text-[11px]"
                  style={{ borderColor: 'var(--oasis-border)', color: 'var(--oasis-text-muted)' }}
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 cursor-pointer rounded-xl px-3 text-[11px] font-semibold"
                  style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
                >
                  Сохранить
                </button>
              </div>
            </form>
          )}

          {/* Entry List */}
          <div className="flex flex-col gap-2">
            {filteredEntries.length === 0 ? (
              <div
                className="rounded-2xl border border-dashed p-4 text-center text-[11px]"
                style={{ borderColor: 'var(--oasis-border-strong)', color: 'var(--oasis-text-subtle)' }}
              >
                {entries.length === 0
                  ? 'Записей пока нет. Нажмите «+», чтобы добавить первый пароль.'
                  : 'По запросу ничего не найдено.'}
              </div>
            ) : (
              filteredEntries.map((entry) => {
                const exactMatch = isOriginExact(activeOrigin, entry.origin);
                const revealed = revealedPasswords[entry.id];

                return (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-2 rounded-2xl border p-3 transition-colors"
                    style={{
                      background: 'var(--oasis-surface)',
                      borderColor: exactMatch ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                            {entry.title}
                          </span>
                          {exactMatch && (
                            <span
                              className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
                              style={{ background: 'var(--oasis-accent-soft)', color: 'var(--oasis-accent)' }}
                            >
                              точный origin
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                          {entry.origin}
                        </div>
                        <div className="truncate text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                          {entry.username}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleAutofill(entry)}
                        disabled={!exactMatch || busy}
                        title={
                          exactMatch
                            ? 'Вручную заполнить форму на активной вкладке'
                            : 'Недоступно: origin текущей вкладки не совпадает'
                        }
                        className="h-7 shrink-0 cursor-pointer rounded-lg px-2.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                        style={{
                          background: exactMatch ? 'var(--oasis-accent)' : 'var(--oasis-surface-hover)',
                          color: exactMatch ? 'var(--oasis-accent-text)' : 'var(--oasis-text-subtle)',
                        }}
                      >
                        Заполнить
                      </button>
                    </div>

                    {revealed !== undefined && (
                      <div
                        className="break-all rounded-lg border px-2 py-1 font-mono text-[11px]"
                        style={{
                          background: 'var(--oasis-input)',
                          borderColor: 'var(--oasis-border)',
                          color: 'var(--oasis-text)',
                        }}
                      >
                        {revealed}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleRevealOrCopy(entry.id, 'reveal')}
                          title={revealed !== undefined ? 'Скрыть пароль' : 'Показать пароль'}
                          className="flex h-6 cursor-pointer items-center gap-1 rounded-lg px-2 text-[10px]"
                          style={{ background: 'var(--oasis-surface-hover)', color: 'var(--oasis-text-muted)' }}
                        >
                          {revealed !== undefined ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          <span>{revealed !== undefined ? 'Скрыть' : 'Показать'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevealOrCopy(entry.id, 'copy')}
                          title="Скопировать пароль"
                          className="flex h-6 cursor-pointer items-center gap-1 rounded-lg px-2 text-[10px]"
                          style={{ background: 'var(--oasis-surface-hover)', color: 'var(--oasis-text-muted)' }}
                        >
                          {copiedKey === `pw:${entry.id}` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>Пароль</span>
                        </button>
                      </div>

                      {confirmDeleteId === entry.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteEntry(entry.id)}
                            disabled={busy}
                            className="h-6 cursor-pointer rounded-lg px-2 text-[10px] font-semibold"
                            style={{ background: 'var(--oasis-danger)', color: '#ffffff' }}
                          >
                            Удалить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-6 cursor-pointer rounded-lg px-1.5 text-[10px]"
                            style={{ color: 'var(--oasis-text-subtle)' }}
                          >
                            Нет
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          title="Удалить запись"
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
                          style={{ color: 'var(--oasis-text-subtle)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default VaultSidebarPanel;
