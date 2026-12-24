import { Check, Download, Globe, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';

interface UpdateStateDto {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unsupported';
  currentVersion: string;
  latestVersion?: string;
  progressPercent?: number;
  message?: string;
  autoUpdateSupported: boolean;
  canCheck: boolean;
  canDownload: boolean;
  canInstall: boolean;
}

interface VaultStatusDto {
  exists: boolean;
  unlocked: boolean;
  entryCount: number;
}

interface ImportProfileDto {
  id: string;
  browserId: string;
  browserName: string;
  profileName: string;
  bookmarksCount: number;
  historyCount: number;
  passwordCount: number;
  appBoundCount: number;
  passwordFormat: string;
  passwordsImportable: boolean;
}

interface ImportResultDto {
  canceled?: boolean;
  bookmarksAdded: number;
  bookmarksSkipped: number;
  historyAdded: number;
  historySkipped: number;
  passwordsImported: number;
  passwordsSkippedDuplicate: number;
  passwordsSkippedInvalid: number;
  passwordsAppBound: number;
  passwordsFailed: number;
}

interface DefaultBrowserStatusDto {
  isDefault: boolean;
  registered: boolean;
  canRegister: boolean;
  executablePath: string;
  httpProgId: string | null;
  httpsProgId: string | null;
  message?: string;
}

interface MakeDefaultResultDto {
  ok: boolean;
  openedSettings: boolean;
  status: DefaultBrowserStatusDto;
  message: string;
}

const SECTION_TITLE_STYLE = { color: 'var(--oasis-text)' };
const CARD_STYLE = {
  background: 'var(--oasis-surface)',
  borderColor: 'var(--oasis-border)',
};
const INPUT_STYLE = {
  background: 'var(--oasis-input)',
  borderColor: 'var(--oasis-border)',
  color: 'var(--oasis-text)',
};

function formatInvokeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const marker = 'Error invoking remote method';
  if (raw.includes(marker)) {
    const parts = raw.split(': ');
    return parts.slice(2).join(': ') || raw;
  }
  return raw;
}

function updateStatusText(state: UpdateStateDto | null): string {
  if (!state) {
    return 'Проверяем состояние обновлений…';
  }
  switch (state.status) {
    case 'unsupported':
      return state.message ?? 'Автообновление недоступно в этой сборке';
    case 'idle':
      return 'Готово к проверке обновлений';
    case 'checking':
      return 'Проверка обновлений…';
    case 'available':
      return state.latestVersion ? `Доступна версия ${state.latestVersion}` : 'Доступно обновление';
    case 'not-available':
      return 'Установлена последняя версия';
    case 'downloading':
      return `Загрузка обновления: ${Math.round(state.progressPercent ?? 0)}%`;
    case 'downloaded':
      return 'Обновление скачано — перезапустите Оазис для установки';
    case 'error':
      return state.message ?? 'Ошибка проверки обновлений';
    default:
      return '';
  }
}

export function UpdatesSection() {
  const [state, setState] = useState<UpdateStateDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    void window.oasis
      .invoke<UpdateStateDto>(OASIS_IPC.updates.getState)
      .then((next) => {
        if (!disposed && next) {
          setState(next);
        }
      })
      .catch(() => undefined);
    const off = window.oasis.on(OASIS_IPC.updates.stateChanged, (payload) => {
      if (payload && typeof payload === 'object') {
        setState(payload as UpdateStateDto);
      }
    });
    return () => {
      disposed = true;
      off();
    };
  }, []);

  const runAction = useCallback(async (channel: string) => {
    setBusy(true);
    setError(null);
    try {
      const next = await window.oasis.invoke<UpdateStateDto | { ok: boolean; message?: string }>(channel);
      if (next && typeof next === 'object' && 'status' in next) {
        setState(next as UpdateStateDto);
      }
    } catch (err) {
      setError(formatInvokeError(err));
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <section className="space-y-2.5">
      <h3 className="text-xs font-semibold" style={SECTION_TITLE_STYLE}>
        Обновления
      </h3>
      <div className="space-y-3 rounded-xl border p-3.5" style={CARD_STYLE}>
        <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--oasis-text)' }}>
          <span className="flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
            <span>Оазис {state?.currentVersion ?? '…'}</span>
          </span>
          {state?.status === 'not-available' && (
            <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--oasis-accent)' }}>
              <Check className="h-3.5 w-3.5" />
              <span>Актуально</span>
            </span>
          )}
        </div>

        <div className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
          {updateStatusText(state)}
        </div>

        {state?.status === 'downloading' && (
          <div
            className="h-1.5 w-full overflow-hidden rounded-full"
            style={{ background: 'var(--oasis-surface-hover)' }}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.round(state.progressPercent ?? 0)}%`, background: 'var(--oasis-accent)' }}
            />
          </div>
        )}

        {error && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px]"
            style={{
              background: 'var(--oasis-danger-soft)',
              borderColor: 'var(--oasis-danger)',
              color: 'var(--oasis-danger)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {state?.canCheck && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(OASIS_IPC.updates.check)}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium disabled:opacity-60"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Проверить обновления</span>
            </button>
          )}
          {state?.canDownload && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(OASIS_IPC.updates.download)}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold disabled:opacity-60"
              style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Скачать обновление</span>
            </button>
          )}
          {state?.canInstall && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(OASIS_IPC.updates.install)}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold disabled:opacity-60"
              style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Перезапустить и установить</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function formatImportSummary(result: ImportResultDto): string {
  const parts: string[] = [];
  if (result.bookmarksAdded > 0 || result.bookmarksSkipped > 0) {
    parts.push(`закладок добавлено: ${result.bookmarksAdded} (пропущено ${result.bookmarksSkipped})`);
  }
  if (result.historyAdded > 0 || result.historySkipped > 0) {
    parts.push(`история: ${result.historyAdded} (пропущено ${result.historySkipped})`);
  }
  if (
    result.passwordsImported > 0 ||
    result.passwordsSkippedDuplicate > 0 ||
    result.passwordsSkippedInvalid > 0 ||
    result.passwordsAppBound > 0 ||
    result.passwordsFailed > 0
  ) {
    parts.push(
      `пароли: импортировано ${result.passwordsImported}, дубликатов ${result.passwordsSkippedDuplicate}, некорректных ${result.passwordsSkippedInvalid}` +
        (result.passwordsAppBound > 0
          ? `, защищено привязкой к браузеру (v20) ${result.passwordsAppBound} — импортируйте CSV-экспорт`
          : '') +
        (result.passwordsFailed > 0 ? `, не расшифровано ${result.passwordsFailed}` : ''),
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Нечего импортировать: подходящих данных не найдено.';
}

export function ImportSection() {
  const [vaultStatus, setVaultStatus] = useState<VaultStatusDto | null>(null);
  const [profiles, setProfiles] = useState<ImportProfileDto[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadVaultStatus = useCallback(async () => {
    try {
      const next = await window.oasis.invoke<VaultStatusDto>(OASIS_IPC.vault.getStatus);
      if (next) {
        setVaultStatus(next);
      }
    } catch {
      // Статус сейфа недоступен — импорт паролей будет недоступен.
    }
  }, []);

  const scanBrowsers = useCallback(async () => {
    setScanning(true);
    setError(null);
    try {
      const list = await window.oasis.invoke<ImportProfileDto[]>(OASIS_IPC.browserImport.scan);
      setProfiles(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(formatInvokeError(err));
      setProfiles([]);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void loadVaultStatus();
    void scanBrowsers();
    const offVault = window.oasis.on(OASIS_IPC.vault.getStatus, (payload) => {
      const next = payload as VaultStatusDto | undefined;
      if (next && typeof next === 'object') {
        setVaultStatus(next);
      }
    });
    return () => offVault();
  }, [loadVaultStatus, scanBrowsers]);

  const vaultUnlocked = Boolean(vaultStatus?.unlocked);

  const importProfile = async (profile: ImportProfileDto, kinds: { passwords?: boolean; bookmarks?: boolean; history?: boolean }): Promise<void> => {
    const key = `${profile.id}:${kinds.passwords ? 'pw' : 'data'}`;
    setBusyKey(key);
    setError(null);
    setResult(null);
    try {
      const res = await window.oasis.invoke<ImportResultDto>(
        OASIS_IPC.browserImport.importProfile,
        profile.id,
        kinds,
      );
      if (res) {
        setResult(res);
      }
    } catch (err) {
      setError(formatInvokeError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const importCsv = async (): Promise<void> => {
    setBusyKey('csv');
    setError(null);
    setResult(null);
    try {
      const res = await window.oasis.invoke<ImportResultDto>(OASIS_IPC.browserImport.importCsv);
      if (res && !res.canceled) {
        setResult(res);
      }
    } catch (err) {
      setError(formatInvokeError(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold" style={SECTION_TITLE_STYLE}>
          Импорт из других браузеров
        </h3>
        <button
          type="button"
          onClick={() => void scanBrowsers()}
          disabled={scanning}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium disabled:opacity-60"
          style={{ color: 'var(--oasis-text-muted)' }}
        >
          <RefreshCw className="h-3 w-3" />
          <span>{scanning ? 'Поиск…' : 'Обновить'}</span>
        </button>
      </div>

      <div className="space-y-3 rounded-xl border p-3.5" style={CARD_STYLE}>
        <div className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
          Закладки и история читаются из профилей Chromium-браузеров. Пароли импортируются в сейф
          (нужен разблокированный сейф). Если пароли защищены привязкой к браузеру (v20, современные
          Edge/Chrome), экспортируйте их в CSV в самом браузере и загрузите файл ниже.
        </div>

        {!vaultUnlocked && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px]"
            style={{
              background: 'var(--oasis-accent-soft)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            Сейф паролей сейчас заблокирован. Данные (закладки и история) можно импортировать сразу,
            а для паролей сначала разблокируйте сейф в боковой панели «Сейф».
          </div>
        )}

        {scanning && !profiles && (
          <div className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
            Ищем установленные браузеры и профили…
          </div>
        )}

        {profiles && profiles.length === 0 && !scanning && (
          <div className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
            Профили Chromium-браузеров не найдены (Edge, Chrome, Яндекс, Brave, Vivaldi, Opera).
          </div>
        )}

        {profiles && profiles.length > 0 && (
          <div className="space-y-2">
            {profiles.map((profile) => {
              const hasData = profile.bookmarksCount > 0 || profile.historyCount > 0;
              const pwBusy = busyKey === `${profile.id}:pw`;
              const dataBusy = busyKey === `${profile.id}:data`;
              return (
                <div
                  key={profile.id}
                  className="rounded-xl border p-3"
                  style={{ background: 'var(--oasis-input)', borderColor: 'var(--oasis-border)' }}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                    <Globe className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
                    <span>{profile.browserName}</span>
                    <span className="font-normal" style={{ color: 'var(--oasis-text-muted)' }}>
                      · {profile.profileName}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                    Закладки: {profile.bookmarksCount} · История: {profile.historyCount} · Пароли:{' '}
                    {profile.passwordCount}
                    {profile.appBoundCount > 0 ? ` (v20: ${profile.appBoundCount})` : ''}
                  </div>
                  {profile.passwordCount > 0 && !profile.passwordsImportable && (
                    <div className="mt-1 text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                      Пароли защищены привязкой к браузеру (v20) — используйте CSV-экспорт из браузера.
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {hasData && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void importProfile(profile, {
                            bookmarks: profile.bookmarksCount > 0,
                            history: profile.historyCount > 0,
                          })
                        }
                        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-60"
                        style={{
                          background: 'var(--oasis-surface)',
                          borderColor: 'var(--oasis-border)',
                          color: 'var(--oasis-text)',
                        }}
                      >
                        <Upload className="h-3 w-3" />
                        <span>{dataBusy ? 'Импорт…' : 'Закладки и история'}</span>
                      </button>
                    )}
                    {profile.passwordCount > 0 && profile.passwordsImportable && (
                      <button
                        type="button"
                        disabled={busyKey !== null || !vaultUnlocked}
                        title={vaultUnlocked ? 'Импортировать пароли в сейф' : 'Сначала разблокируйте сейф'}
                        onClick={() => void importProfile(profile, { passwords: true })}
                        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                        style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>{pwBusy ? 'Импорт…' : `Пароли (${profile.passwordCount})`}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={busyKey !== null || !vaultUnlocked}
            title={vaultUnlocked ? 'Выбрать CSV-файл с паролями' : 'Сначала разблокируйте сейф'}
            onClick={() => void importCsv()}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{busyKey === 'csv' ? 'Импорт CSV…' : 'Импортировать пароли из CSV…'}</span>
          </button>
        </div>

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

        {result && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
            style={{
              background: 'var(--oasis-accent-soft)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            {formatImportSummary(result)}
          </div>
        )}
      </div>
    </section>
  );
}

export function DefaultBrowserSection() {
  const [status, setStatus] = useState<DefaultBrowserStatusDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const next = await window.oasis.invoke<DefaultBrowserStatusDto>(OASIS_IPC.defaultBrowser.getStatus);
      if (next) {
        setStatus(next);
      }
    } catch (err) {
      setError(formatInvokeError(err));
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const makeDefault = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await window.oasis.invoke<MakeDefaultResultDto>(OASIS_IPC.defaultBrowser.makeDefault);
      if (res?.status) {
        setStatus(res.status);
      }
      if (res?.message) {
        setMessage(res.message);
      }
    } catch (err) {
      setError(formatInvokeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2.5">
      <h3 className="text-xs font-semibold" style={SECTION_TITLE_STYLE}>
        Браузер по умолчанию
      </h3>
      <div className="space-y-3 rounded-xl border p-3.5" style={CARD_STYLE}>
        <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--oasis-text)' }}>
          <span className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
            <span>Статус в Windows</span>
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{
              background: status?.isDefault ? 'var(--oasis-accent-soft)' : 'var(--oasis-surface-hover)',
              color: status?.isDefault ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
            }}
          >
            {status ? (status.isDefault ? 'По умолчанию' : status.registered ? 'Зарегистрирован' : 'Не зарегистрирован') : '…'}
          </span>
        </div>

        <div className="text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
          {status?.message ??
            'Windows разрешает выбрать браузер по умолчанию только в системных параметрах. Кнопка зарегистрирует Оазис и откроет нужное окно.'}
        </div>

        {message && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px]"
            style={{
              background: 'var(--oasis-accent-soft)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            {message}
          </div>
        )}

        {error && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px]"
            style={{
              background: 'var(--oasis-danger-soft)',
              borderColor: 'var(--oasis-danger)',
              color: 'var(--oasis-danger)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || (status !== null && !status.canRegister)}
            title={status && !status.canRegister ? 'Доступно только в упакованной версии' : 'Зарегистрировать и открыть параметры Windows'}
            onClick={() => void makeDefault()}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: 'var(--oasis-accent)', color: 'var(--oasis-accent-text)' }}
          >
            <Check className="h-3.5 w-3.5" />
            <span>{busy ? 'Регистрация…' : 'Сделать браузером по умолчанию'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Обновить статус</span>
          </button>
        </div>
      </div>
    </section>
  );
}
