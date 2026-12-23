import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Layers,
  Power,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { OASIS_IPC } from '../../../shared/ipc-channels.ts';

interface GameServerInfoDto {
  url: string;
  host: '127.0.0.1';
  port: number;
  rootDir: string;
  running: boolean;
}

interface GameModeMetricsDto {
  fps: number | null;
  rssMb: number;
  heapUsedMb: number;
  suspendedTabs: number;
  suspendedModules: string[];
  updatedAt: number;
}

interface GameModeStatusDto {
  enabled: boolean;
  fullscreen: boolean;
  closeTabShortcutLocked: boolean;
  backgroundThrottlingDisabled: boolean;
  metrics: GameModeMetricsDto;
  server: GameServerInfoDto | null;
}

interface StartLocalServerResult {
  started: boolean;
  server: GameServerInfoDto | null;
  status: GameModeStatusDto;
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

export function GameModePanel() {
  const [status, setStatus] = useState<GameModeStatusDto | null>(null);
  const [wantFullscreen, setWantFullscreen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const next = await window.oasis.invoke<GameModeStatusDto>(OASIS_IPC.gameMode.getStatus);
      setStatus(next);
      setError(null);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const offStatus = window.oasis.on(OASIS_IPC.gameMode.statusChanged, (payload) => {
      if (payload && typeof payload === 'object') {
        setStatus(payload as GameModeStatusDto);
      }
    });
    return () => {
      offStatus();
    };
  }, [loadStatus]);

  const handleToggleGameMode = async () => {
    setBusy(true);
    setError(null);
    try {
      const target = !(status?.enabled ?? false);
      const next = await window.oasis.invoke<GameModeStatusDto>(OASIS_IPC.gameMode.toggle, {
        enabled: target,
        fullscreen: wantFullscreen,
      });
      setStatus(next);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSuspendBackground = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await window.oasis.invoke<{ suspendedTabs: number; status: GameModeStatusDto }>(
        OASIS_IPC.gameMode.suspendBackground,
      );
      setStatus(res.status);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResumeBackground = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await window.oasis.invoke<{ resumedTabs: number; status: GameModeStatusDto }>(
        OASIS_IPC.gameMode.resumeBackground,
      );
      setStatus(res.status);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStartLocalGame = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await window.oasis.invoke<StartLocalServerResult>(
        OASIS_IPC.gameMode.startLocalServer,
      );
      if (res?.status) {
        setStatus(res.status);
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStopLocalGame = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await window.oasis.invoke<{ stopped: boolean; status: GameModeStatusDto }>(
        OASIS_IPC.gameMode.stopLocalServer,
      );
      if (res?.status) {
        setStatus(res.status);
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyServerUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setError('Не удалось скопировать адрес сервера');
    }
  };

  const handleOpenServerTab = async (url: string) => {
    try {
      await window.oasis.invoke(OASIS_IPC.tabs.create, url, true);
    } catch (err) {
      setError(formatError(err));
    }
  };

  if (loading) {
    return (
      <div
        className="rounded-2xl border p-4 text-xs"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
          color: 'var(--oasis-text-muted)',
        }}
      >
        Загрузка игрового режима...
      </div>
    );
  }

  const enabled = Boolean(status?.enabled);
  const metrics = status?.metrics;
  const server = status?.server ?? null;

  return (
    <div className="oasis-fade-in flex flex-col gap-3">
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

      {/* Main calm toggle */}
      <div
        className="flex flex-col gap-3 rounded-2xl border p-4"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: enabled ? 'var(--oasis-accent)' : 'var(--oasis-border)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              background: enabled ? 'var(--oasis-accent)' : 'var(--oasis-accent-soft)',
              color: enabled ? 'var(--oasis-accent-text)' : 'var(--oasis-accent)',
            }}
          >
            <Gamepad2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Игровой режим HTML5
            </div>
            <div className="text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
              WebGPU · WebGL2 · WASM · без троттлинга
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleGameMode()}
          disabled={busy}
          className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl text-xs font-semibold transition-all disabled:opacity-60"
          style={{
            background: enabled ? 'var(--oasis-danger-soft)' : 'var(--oasis-accent)',
            color: enabled ? 'var(--oasis-danger)' : 'var(--oasis-accent-text)',
            border: enabled ? '1px solid var(--oasis-danger)' : '1px solid transparent',
          }}
        >
          <Power className="h-4 w-4" />
          <span>
            {enabled
              ? 'Выйти из игрового режима'
              : 'Игровой режим (максимум GPU/RAM)'}
          </span>
        </button>

        <label
          className="flex cursor-pointer items-center gap-2 text-[11px]"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <input
            type="checkbox"
            checked={wantFullscreen}
            onChange={(e) => setWantFullscreen(e.target.checked)}
            disabled={enabled}
            className="accent-[var(--oasis-accent)]"
          />
          <span>Полноэкранный холст без верхней панели</span>
        </label>

        {status?.closeTabShortcutLocked && (
          <div
            className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px]"
            style={{ background: 'var(--oasis-accent-soft)', color: 'var(--oasis-accent)' }}
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>Защита от случайного Ctrl+W активна</span>
          </div>
        )}
      </div>

      {/* Metrics grid */}
      <div className="grid grid-cols-3 gap-2">
        <div
          className="flex flex-col gap-1 rounded-2xl border p-2.5"
          style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            <Activity className="h-3 w-3" />
            <span>FPS</span>
          </div>
          <div className="text-base font-semibold tabular-nums" style={{ color: 'var(--oasis-text)' }}>
            {metrics?.fps ?? '—'}
          </div>
        </div>

        <div
          className="flex flex-col gap-1 rounded-2xl border p-2.5"
          style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            <HardDrive className="h-3 w-3" />
            <span>RAM</span>
          </div>
          <div className="text-base font-semibold tabular-nums" style={{ color: 'var(--oasis-text)' }}>
            {metrics ? `${metrics.rssMb}` : '—'}
            <span className="ml-0.5 text-[10px] font-normal" style={{ color: 'var(--oasis-text-subtle)' }}>
              МБ
            </span>
          </div>
        </div>

        <div
          className="flex flex-col gap-1 rounded-2xl border p-2.5"
          style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            <Layers className="h-3 w-3" />
            <span>Фон</span>
          </div>
          <div className="text-base font-semibold tabular-nums" style={{ color: 'var(--oasis-text)' }}>
            {metrics?.suspendedTabs ?? 0}
          </div>
        </div>
      </div>

      {/* Tab freeze controls */}
      <div
        className="flex flex-col gap-2 rounded-2xl border p-3"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
          Управление фоновыми вкладками
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSuspendBackground()}
            disabled={busy}
            className="flex-1 cursor-pointer rounded-xl border py-2 text-[11px] font-medium transition-colors"
            style={{
              background: 'var(--oasis-surface-hover)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            Заморозить фон
          </button>
          <button
            type="button"
            onClick={() => void handleResumeBackground()}
            disabled={busy}
            className="flex-1 cursor-pointer rounded-xl border py-2 text-[11px] font-medium transition-colors"
            style={{
              background: 'var(--oasis-surface-hover)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            Разморозить
          </button>
        </div>
        {metrics && metrics.suspendedModules.length > 0 && (
          <div className="text-[10px] leading-relaxed" style={{ color: 'var(--oasis-text-subtle)' }}>
            На паузе: {metrics.suspendedModules.join(', ')}
          </div>
        )}
      </div>

      {/* Local COOP/COEP server */}
      <div
        className="flex flex-col gap-2.5 rounded-2xl border p-3.5"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
            Локальный сервер COOP / COEP
          </div>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-medium"
            style={{
              background: server ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface-hover)',
              color: server ? 'var(--oasis-accent)' : 'var(--oasis-text-subtle)',
            }}
          >
            {server ? '127.0.0.1' : 'Остановлен'}
          </span>
        </div>

        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
          Запуск сборок Unity WebGL, Godot 4 и Emscripten WASM с заголовками <code>same-origin</code> / <code>require-corp</code> для <code>SharedArrayBuffer</code> и поддержкой <code>.br</code> / <code>.gz</code>.
        </p>

        {!server ? (
          <button
            type="button"
            onClick={() => void handleStartLocalGame()}
            disabled={busy}
            className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-60"
            style={{
              background: 'var(--oasis-accent-soft)',
              borderColor: 'var(--oasis-accent)',
              color: 'var(--oasis-accent)',
            }}
          >
            <FolderOpen className="h-4 w-4" />
            <span>Запустить локальную HTML5 / WebGL игру (папка)</span>
          </button>
        ) : (
          <div className="flex flex-col gap-2">
            <div
              className="flex items-center gap-1.5 rounded-xl border px-2.5 py-2"
              style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)' }}
            >
              <code className="min-w-0 flex-1 truncate font-mono text-[11px]" style={{ color: 'var(--oasis-text)' }}>
                {server.url}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyServerUrl(server.url)}
                title="Копировать URL"
                className="cursor-pointer p-1"
                style={{ color: 'var(--oasis-accent)' }}
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="truncate text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }} title={server.rootDir}>
              Папка: {server.rootDir}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenServerTab(server.url)}
                className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-[11px] font-semibold"
                style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Открыть</span>
              </button>
              <button
                type="button"
                onClick={() => void handleStopLocalGame()}
                disabled={busy}
                className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-[11px] font-semibold"
                style={{
                  background: 'var(--oasis-danger-soft)',
                  borderColor: 'var(--oasis-danger)',
                  color: 'var(--oasis-danger)',
                }}
              >
                <Square className="h-3 w-3" />
                <span>Остановить сервер</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default GameModePanel;
