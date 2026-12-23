import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Globe,
  PauseCircle,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { OASIS_IPC } from '../../../shared/ipc-channels.ts';
import type { VpnStatusState } from '../../../shared/types.ts';

type BypassMode = 'auto' | 'pac' | 'direct';
type RuCertsMode = 'oasis' | 'system';

interface BypassStatusDto extends VpnStatusState {
  statusMessage: string;
  mode: BypassMode;
  effectiveRouting: 'pac' | 'system' | 'direct';
  effectiveProxy: string | null;
  proxyConfigured: boolean;
  proxyUrl: string;
  targetDomains: string[];
  lanExclusions: string[];
  dohUrl: string;
  dpiBinaryPath: string;
  dpiArgs: string[];
  dpiRunning: boolean;
  dpiPid?: number;
  dpiError?: string;
  zapretRunning: boolean;
  zapretProcesses: string[];
}

interface CertStoreStatusDto {
  present: boolean;
  currentUserRoot: boolean;
  localMachineRoot: boolean;
  matchedSubjects: string[];
  matchedThumbprints: string[];
  error?: string;
}

interface RuCertsStatusDto {
  mode: RuCertsMode;
  certsLoaded: boolean;
  certsDir: string;
  rootFingerprint256?: string;
  subFingerprint256?: string;
  rootValidTo?: string;
  subValidTo?: string;
  store: CertStoreStatusDto;
  lastError?: string;
}

interface SiteProbeResultDto {
  url: string;
  hostname: string;
  ok: boolean;
  statusCode?: number;
  latencyMs: number;
  authorized: boolean;
  issuer?: string;
  subject?: string;
  error?: string;
}

interface SiteCheckResponseDto {
  ok: boolean;
  error?: string;
  results: SiteProbeResultDto[];
}

interface InstallCertResponseDto {
  ok: boolean;
  cancelled?: boolean;
  message: string;
  error?: string;
  status?: RuCertsStatusDto;
}

const DEFAULT_LAN_EXCLUSIONS = ['Radmin VPN', 'Hamachi', 'ZeroTier'];

const BYPASS_MODES: Array<{ id: BypassMode; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'pac', label: 'PAC' },
  { id: 'direct', label: 'Прямо' },
];

function splitDomainsText(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitArgsText(text: string): string[] {
  return text
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function NetworkRuPanel() {
  const [bypassStatus, setBypassStatus] = useState<BypassStatusDto | null>(null);
  const [certStatus, setCertStatus] = useState<RuCertsStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Editable bypass inputs
  const [proxyInput, setProxyInput] = useState('socks5://127.0.0.1:1080');
  const [dohInput, setDohInput] = useState('');
  const [domainsInput, setDomainsInput] = useState('');
  const [dpiPathInput, setDpiPathInput] = useState('');
  const [dpiArgsInput, setDpiArgsInput] = useState('-i 127.0.0.1 -p 1080');
  const [newLanInput, setNewLanInput] = useState('');
  const [savingBypass, setSavingBypass] = useState(false);

  // Ru certs UI state
  const [probingSites, setProbingSites] = useState(false);
  const [siteResults, setSiteResults] = useState<SiteProbeResultDto[]>([]);
  const [siteProbeError, setSiteProbeError] = useState<string | null>(null);
  const [confirmInstallOpen, setConfirmInstallOpen] = useState(false);
  const [installingCerts, setInstallingCerts] = useState(false);
  const [certFeedback, setCertFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );

  const hydrateBypassForm = useCallback((status: BypassStatusDto): void => {
    setProxyInput(status.proxyUrl);
    setDohInput(status.dohUrl);
    setDomainsInput(status.targetDomains.join('\n'));
    setDpiPathInput(status.dpiBinaryPath);
    setDpiArgsInput(status.dpiArgs.join(' '));
  }, []);

  const refreshAll = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const [nextBypass, nextCert] = await Promise.all([
        window.oasis.invoke<BypassStatusDto>(OASIS_IPC.bypass.getStatus),
        window.oasis.invoke<RuCertsStatusDto>(OASIS_IPC.ruCerts.checkStatus),
      ]);
      if (nextBypass) {
        setBypassStatus(nextBypass);
        hydrateBypassForm(nextBypass);
      }
      if (nextCert) {
        setCertStatus(nextCert);
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось загрузить статус сетевых модулей',
      });
    } finally {
      setLoading(false);
    }
  }, [hydrateBypassForm]);

  useEffect(() => {
    void refreshAll();
    const unsubscribe = window.oasis.on(OASIS_IPC.bypass.statusChanged, (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const next = payload as BypassStatusDto;
        setBypassStatus(next);
      }
    });
    return unsubscribe;
  }, [refreshAll]);

  const handleSetBypassMode = async (mode: BypassMode): Promise<void> => {
    setFeedback(null);
    try {
      const updated = await window.oasis.invoke<BypassStatusDto>(OASIS_IPC.bypass.setMode, { mode });
      setBypassStatus(updated);
      setFeedback({ kind: 'ok', text: `Режим обхода: ${mode}` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось переключить режим обхода',
      });
    }
  };

  const handleSaveBypassConfig = async (): Promise<void> => {
    setSavingBypass(true);
    setFeedback(null);
    try {
      const dpiArgs = splitArgsText(dpiArgsInput);
      const targetDomains = splitDomainsText(domainsInput);
      await window.oasis.invoke<BypassStatusDto>(OASIS_IPC.bypass.setProxy, {
        proxyUrl: proxyInput.trim(),
        dohUrl: dohInput.trim(),
        dpiBinaryPath: dpiPathInput.trim(),
        dpiArgs,
      });
      const updated = await window.oasis.invoke<BypassStatusDto>(OASIS_IPC.bypass.updateRules, {
        targetDomains,
      });
      setBypassStatus(updated);
      hydrateBypassForm(updated);
      setFeedback({ kind: 'ok', text: 'Настройки обхода сохранены и применены' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Ошибка сохранения настроек обхода',
      });
    } finally {
      setSavingBypass(false);
    }
  };

  const currentLanExclusions = bypassStatus?.lanExclusions ?? DEFAULT_LAN_EXCLUSIONS;

  const handleUpdateLanExclusions = async (nextList: string[]): Promise<void> => {
    setFeedback(null);
    try {
      const updated = await window.oasis.invoke<BypassStatusDto>(
        OASIS_IPC.bypass.updateLanExclusions,
        { lanExclusions: nextList },
      );
      setBypassStatus(updated);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось обновить список LAN-исключений',
      });
    }
  };

  const handleAddLanExclusion = async (): Promise<void> => {
    const trimmed = newLanInput.trim();
    if (!trimmed) {
      return;
    }
    const exists = currentLanExclusions.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase(),
    );
    if (exists) {
      setNewLanInput('');
      return;
    }
    setNewLanInput('');
    await handleUpdateLanExclusions([...currentLanExclusions, trimmed]);
  };

  const handleSetCertMode = async (mode: RuCertsMode): Promise<void> => {
    setCertFeedback(null);
    try {
      const updated = await window.oasis.invoke<RuCertsStatusDto>(OASIS_IPC.ruCerts.setMode, {
        mode,
      });
      setCertStatus(updated);
      setCertFeedback({
        kind: 'ok',
        text:
          mode === 'oasis'
            ? 'Включена изолированная проверка внутри Оазиса'
            : 'Используется системное хранилище Windows',
      });
    } catch (err) {
      setCertFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось сменить режим сертификатов',
      });
    }
  };

  const handleCheckSites = async (): Promise<void> => {
    setProbingSites(true);
    setSiteProbeError(null);
    try {
      const response = await window.oasis.invoke<SiteCheckResponseDto>(
        OASIS_IPC.ruCerts.checkSites,
      );
      if (!response.ok) {
        setSiteProbeError(response.error ?? 'Ошибка проверки сайтов');
        setSiteResults([]);
      } else {
        setSiteResults(response.results);
      }
    } catch (err) {
      setSiteProbeError(err instanceof Error ? err.message : 'Не удалось выполнить TLS-проверку');
    } finally {
      setProbingSites(false);
    }
  };

  const handleConfirmInstallCerts = async (): Promise<void> => {
    setInstallingCerts(true);
    setCertFeedback(null);
    try {
      const res = await window.oasis.invoke<InstallCertResponseDto>(
        OASIS_IPC.ruCerts.installCurrentUser,
        { confirmed: true },
      );
      if (res.status) {
        setCertStatus(res.status);
      }
      setCertFeedback({
        kind: res.ok ? 'ok' : 'error',
        text: res.ok ? res.message : res.error || res.message,
      });
      setConfirmInstallOpen(false);
    } catch (err) {
      setCertFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Ошибка установки сертификатов',
      });
    } finally {
      setInstallingCerts(false);
    }
  };

  const vpnActive = Boolean(bypassStatus?.vpnActive);
  const ignoredLan = bypassStatus?.ignoredLanAdapters ?? [];

  const statusBadge = vpnActive
    ? {
        text: 'Активен VPN — обход на паузе',
        bg: 'var(--oasis-warn-soft)',
        color: 'var(--oasis-warn)',
        icon: PauseCircle,
      }
    : bypassStatus?.mode === 'direct'
      ? {
          text: 'Прямой режим (без PAC)',
          bg: 'var(--oasis-surface-hover)',
          color: 'var(--oasis-text-muted)',
          icon: Globe,
        }
      : !bypassStatus?.proxyConfigured
        ? {
            text: 'Прокси не настроен',
            bg: 'var(--oasis-warn-soft)',
            color: 'var(--oasis-warn)',
            icon: AlertTriangle,
          }
        : ignoredLan.length > 0
          ? {
              text: `${ignoredLan.join(', ')} исключён как LAN`,
              bg: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
              icon: ShieldCheck,
            }
          : {
              text: 'Обход работает',
              bg: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
              icon: CheckCircle2,
            };

  const BadgeIcon = statusBadge.icon;

  return (
    <div className="oasis-fade-in flex flex-col gap-3">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-xl"
            style={{ background: 'var(--oasis-accent-soft)', color: 'var(--oasis-accent)' }}
          >
            <Shield className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Сеть РФ и обход
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
              Детектор VPN и НУЦ Минцифры
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          title="Обновить состояние"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border transition-colors"
          style={{
            borderColor: 'var(--oasis-border)',
            color: 'var(--oasis-text-muted)',
            background: 'var(--oasis-surface)',
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* VPN / Bypass status card */}
      <section
        className="space-y-2.5 rounded-2xl border p-3.5"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
            style={{ background: statusBadge.bg, color: statusBadge.color }}
          >
            <BadgeIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{statusBadge.text}</span>
          </span>
          {!vpnActive && ignoredLan.length > 0 && bypassStatus?.mode !== 'direct' && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                background: 'var(--oasis-accent-soft)',
                color: 'var(--oasis-accent)',
              }}
            >
              Обход работает
            </span>
          )}
        </div>

        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
          {bypassStatus?.statusMessage ?? 'Опрос сетевых адаптеров...'}
        </p>

        {/* Mode toggle */}
        <div
          className="grid grid-cols-3 gap-1 rounded-xl border p-1"
          style={{ borderColor: 'var(--oasis-border)', background: 'var(--oasis-input)' }}
        >
          {BYPASS_MODES.map((item) => {
            const active = (bypassStatus?.mode ?? 'auto') === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void handleSetBypassMode(item.id)}
                className="cursor-pointer rounded-lg py-1 text-[11px] font-medium transition-colors"
                style={{
                  background: active ? 'var(--oasis-accent)' : 'transparent',
                  color: active ? 'var(--oasis-accent-text)' : 'var(--oasis-text-muted)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Zapret & DPI indicators */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5" style={{ color: 'var(--oasis-text-muted)' }}>
              <Terminal className="h-3.5 w-3.5" />
              <span>zapret (winws / winws2)</span>
            </span>
            <span
              className="font-medium"
              style={{
                color: bypassStatus?.zapretRunning
                  ? 'var(--oasis-accent)'
                  : 'var(--oasis-text-subtle)',
              }}
            >
              {bypassStatus?.zapretRunning
                ? `Запущен (${bypassStatus.zapretProcesses.join(', ')})`
                : 'Не обнаружен'}
            </span>
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5" style={{ color: 'var(--oasis-text-muted)' }}>
              <Activity className="h-3.5 w-3.5" />
              <span>Локальный DPI-хелпер</span>
            </span>
            <span
              className="font-medium"
              style={{
                color: bypassStatus?.dpiRunning
                  ? 'var(--oasis-accent)'
                  : bypassStatus?.dpiError
                    ? 'var(--oasis-danger)'
                    : 'var(--oasis-text-subtle)',
              }}
            >
              {bypassStatus?.dpiRunning
                ? `Работает (PID ${bypassStatus.dpiPid ?? '?'})`
                : bypassStatus?.dpiError
                  ? 'Ошибка запуска'
                  : vpnActive
                    ? 'На паузе'
                    : 'Выключен'}
            </span>
          </div>
          {bypassStatus?.dpiError && (
            <p className="text-[10px]" style={{ color: 'var(--oasis-danger)' }}>
              {bypassStatus.dpiError}
            </p>
          )}
        </div>
      </section>

      {/* LAN exclusions */}
      <section
        className="space-y-2 rounded-2xl border p-3.5"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
          Исключения LAN (не считаются интернет-VPN)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {currentLanExclusions.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
              style={{
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
                background: 'var(--oasis-input)',
              }}
            >
              <span>{item}</span>
              <button
                type="button"
                onClick={() =>
                  void handleUpdateLanExclusions(
                    currentLanExclusions.filter((entry) => entry !== item),
                  )
                }
                title={`Удалить ${item}`}
                className="cursor-pointer opacity-70 hover:opacity-100"
                style={{ color: 'var(--oasis-text-muted)' }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newLanInput}
            onChange={(e) => setNewLanInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void handleAddLanExclusion();
              }
            }}
            placeholder="Например: Radmin VPN"
            className="min-w-0 flex-1 rounded-lg border px-2.5 py-1 text-[11px] outline-none"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          />
          <button
            type="button"
            onClick={() => void handleAddLanExclusion()}
            className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить</span>
          </button>
        </div>
      </section>

      {/* Proxy & Target domains */}
      <section
        className="space-y-2.5 rounded-2xl border p-3.5"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
          Прокси и доменный роутинг (PAC)
        </div>

        <label className="block space-y-1">
          <span className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            Адрес прокси (SOCKS5 / HTTP)
          </span>
          <input
            type="text"
            value={proxyInput}
            onChange={(e) => setProxyInput(e.target.value)}
            placeholder="socks5://127.0.0.1:1080"
            className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          />
        </label>

        <p className="text-[10px] leading-relaxed" style={{ color: 'var(--oasis-text-subtle)' }}>
          {bypassStatus?.proxyConfigured
            ? 'Обход настроен. 127.0.0.1:1080 — порт локального DPI-хелпера; можно указать и внешний SOCKS5/HTTP-прокси.'
            : 'Обход выключен: укажите путь к ciadpi/byedpi (он откроет 127.0.0.1:1080) или внешний прокси. Без этого сайты открываются напрямую.'}
        </p>

        <label className="block space-y-1">
          <span className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            Опциональный DoH URL
          </span>
          <input
            type="text"
            value={dohInput}
            onChange={(e) => setDohInput(e.target.value)}
            placeholder="https://dns.google/dns-query"
            className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            Целевые домены (по одному на строку; .ru, .рф, Госуслуги и банки всегда DIRECT)
          </span>
          <textarea
            value={domainsInput}
            onChange={(e) => setDomainsInput(e.target.value)}
            rows={4}
            className="oasis-scroll w-full resize-y rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          />
        </label>

        <div className="space-y-1.5 border-t pt-2" style={{ borderColor: 'var(--oasis-border)' }}>
          <label className="block space-y-1">
            <span className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
              Путь к ciadpi.exe / byedpi (опционально, без UAC)
            </span>
            <input
              type="text"
              value={dpiPathInput}
              onChange={(e) => setDpiPathInput(e.target.value)}
              placeholder="C:\Tools\byedpi\ciadpi.exe"
              className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
              Аргументы запуска DPI-хелпера
            </span>
            <input
              type="text"
              value={dpiArgsInput}
              onChange={(e) => setDpiArgsInput(e.target.value)}
              placeholder="-i 127.0.0.1 -p 1080"
              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            />
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveBypassConfig()}
          disabled={savingBypass}
          className="w-full cursor-pointer rounded-xl py-1.5 text-[11px] font-semibold transition-opacity disabled:opacity-60"
          style={{
            background: 'var(--oasis-accent)',
            color: 'var(--oasis-accent-text)',
          }}
        >
          {savingBypass ? 'Сохранение...' : 'Сохранить настройки обхода'}
        </button>

        {feedback && (
          <p
            className="text-[11px]"
            style={{
              color: feedback.kind === 'ok' ? 'var(--oasis-accent)' : 'var(--oasis-danger)',
            }}
          >
            {feedback.text}
          </p>
        )}
      </section>

      {/* Russian Trusted CA certificates */}
      <section
        className="space-y-2.5 rounded-2xl border p-3.5"
        style={{ background: 'var(--oasis-surface)', borderColor: 'var(--oasis-border)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {certStatus?.certsLoaded ? (
              <ShieldCheck className="h-4 w-4" style={{ color: 'var(--oasis-accent)' }} />
            ) : (
              <ShieldAlert className="h-4 w-4" style={{ color: 'var(--oasis-warn)' }} />
            )}
            <span className="text-[11px] font-semibold" style={{ color: 'var(--oasis-text)' }}>
              Сертификаты НУЦ Минцифры РФ
            </span>
          </div>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-medium"
            style={{
              background: certStatus?.store.currentUserRoot
                ? 'var(--oasis-accent-soft)'
                : 'var(--oasis-warn-soft)',
              color: certStatus?.store.currentUserRoot
                ? 'var(--oasis-accent)'
                : 'var(--oasis-warn)',
            }}
          >
            {certStatus?.store.currentUserRoot
              ? 'В Windows Root'
              : 'Нет в CurrentUser\\Root'}
          </span>
        </div>

        {/* Cert mode switcher */}
        <div
          className="grid grid-cols-2 gap-1 rounded-xl border p-1"
          style={{ borderColor: 'var(--oasis-border)', background: 'var(--oasis-input)' }}
        >
          <button
            type="button"
            onClick={() => void handleSetCertMode('oasis')}
            className="cursor-pointer rounded-lg py-1 text-[11px] font-medium transition-colors"
            style={{
              background: (certStatus?.mode ?? 'oasis') === 'oasis' ? 'var(--oasis-accent)' : 'transparent',
              color:
                (certStatus?.mode ?? 'oasis') === 'oasis'
                  ? 'var(--oasis-accent-text)'
                  : 'var(--oasis-text-muted)',
            }}
          >
            Только внутри Оазиса
          </button>
          <button
            type="button"
            onClick={() => void handleSetCertMode('system')}
            className="cursor-pointer rounded-lg py-1 text-[11px] font-medium transition-colors"
            style={{
              background: certStatus?.mode === 'system' ? 'var(--oasis-accent)' : 'transparent',
              color:
                certStatus?.mode === 'system'
                  ? 'var(--oasis-accent-text)'
                  : 'var(--oasis-text-muted)',
            }}
          >
            Системное хранилище
          </button>
        </div>

        {certStatus?.lastError && (
          <p className="text-[11px]" style={{ color: 'var(--oasis-danger)' }}>
            {certStatus.lastError}
          </p>
        )}

        <div className="space-y-1 text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
          <div>
            Cert:\CurrentUser\Root:{' '}
            <strong style={{ color: 'var(--oasis-text)' }}>
              {certStatus?.store.currentUserRoot ? 'найдены' : 'не найдены'}
            </strong>
            {' · '}
            LocalMachine\Root:{' '}
            <strong style={{ color: 'var(--oasis-text)' }}>
              {certStatus?.store.localMachineRoot ? 'найдены' : 'не найдены'}
            </strong>
          </div>
          {certStatus?.rootValidTo && (
            <div>Root CA действует до: {certStatus.rootValidTo}</div>
          )}
          {certStatus?.subValidTo && (
            <div>Sub CA действует до: {certStatus.subValidTo}</div>
          )}
        </div>

        {/* Probe sites button */}
        <button
          type="button"
          onClick={() => void handleCheckSites()}
          disabled={probingSites}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-1.5 text-[11px] font-medium transition-colors disabled:opacity-60"
          style={{
            borderColor: 'var(--oasis-border-strong)',
            background: 'var(--oasis-input)',
            color: 'var(--oasis-text)',
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${probingSites ? 'animate-spin' : ''}`} />
          <span>{probingSites ? 'Проверка...' : 'Проверить Госуслуги и банки'}</span>
        </button>

        {siteProbeError && (
          <p className="text-[11px]" style={{ color: 'var(--oasis-danger)' }}>
            {siteProbeError}
          </p>
        )}

        {siteResults.length > 0 && (
          <div className="space-y-1.5">
            {siteResults.map((site) => (
              <div
                key={site.url}
                className="flex items-start justify-between gap-2 rounded-xl border px-2.5 py-2 text-[11px]"
                style={{
                  borderColor: 'var(--oasis-border)',
                  background: 'var(--oasis-input)',
                }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--oasis-text)' }}>
                    {site.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-accent)' }} />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-danger)' }} />
                    )}
                    <span className="truncate">{site.hostname}</span>
                  </div>
                  <div className="truncate text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                    {site.ok
                      ? `TLS OK${site.issuer ? ` · ${site.issuer}` : ''}`
                      : site.error ?? 'Ошибка TLS'}
                  </div>
                </div>
                <span className="shrink-0 text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                  {site.statusCode ? `${site.statusCode} · ` : ''}
                  {site.latencyMs} мс
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Install with explicit confirmation */}
        {!confirmInstallOpen ? (
          <button
            type="button"
            onClick={() => {
              setCertFeedback(null);
              setConfirmInstallOpen(true);
            }}
            className="w-full cursor-pointer rounded-xl py-1.5 text-[11px] font-medium transition-colors"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            Установить в Cert:\CurrentUser\Root
          </button>
        ) : (
          <div
            className="space-y-2 rounded-xl border p-2.5"
            style={{
              borderColor: 'var(--oasis-warn)',
              background: 'var(--oasis-warn-soft)',
            }}
          >
            <div className="flex items-start gap-1.5 text-[11px]" style={{ color: 'var(--oasis-text)' }}>
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--oasis-warn)' }} />
              <span>
                Добавить официальные корневой и промежуточный сертификаты НУЦ Минцифры РФ в
                пользовательское хранилище Windows? (права администратора не требуются)
              </span>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void handleConfirmInstallCerts()}
                disabled={installingCerts}
                className="flex-1 cursor-pointer rounded-lg py-1 text-[11px] font-semibold disabled:opacity-60"
                style={{
                  background: 'var(--oasis-accent)',
                  color: 'var(--oasis-accent-text)',
                }}
              >
                {installingCerts ? 'Установка...' : 'Подтвердить'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmInstallOpen(false)}
                disabled={installingCerts}
                className="flex-1 cursor-pointer rounded-lg border py-1 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--oasis-border-strong)',
                  background: 'var(--oasis-surface-solid)',
                  color: 'var(--oasis-text)',
                }}
              >
                Отмена
              </button>
            </div>
          </div>
        )}

        {certFeedback && (
          <p
            className="text-[11px]"
            style={{
              color: certFeedback.kind === 'ok' ? 'var(--oasis-accent)' : 'var(--oasis-danger)',
            }}
          >
            {certFeedback.text}
          </p>
        )}
      </section>
    </div>
  );
}

export default NetworkRuPanel;
