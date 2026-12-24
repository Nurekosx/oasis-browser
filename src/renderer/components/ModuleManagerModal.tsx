import { AlertCircle, CheckCircle2, Circle, Puzzle, X } from 'lucide-react';
import { useState } from 'react';
import type { ModuleStatus, OasisModuleId } from '../../shared/module-contract.ts';

interface ModuleManagerModalProps {
  modules: ModuleStatus[];
  onToggleModule: (id: OasisModuleId, enabled: boolean) => Promise<void>;
  onClose: () => void;
}

const ALL_MODULE_CATALOG: Array<{
  id: OasisModuleId;
  title: string;
  description: string;
}> = [
  {
    id: 'focus-mode',
    title: 'Режим фокуса и чтения',
    description: 'Скрытие панелей, мягкое приглушение ярких сайтов и звуки природы.',
  },
  {
    id: 'ai-agents',
    title: 'ИИ-агенты',
    description: 'Tooken Club, LM Studio, Ollama и пошаговый браузерный агент с подтверждением.',
  },
  {
    id: 'translator',
    title: 'Перевод текста, фото и видео',
    description: 'Выделение, полная страница, OCR-оверлей на картинках и VOT-перевод видео.',
  },
  {
    id: 'bypass',
    title: 'Гибридный обход и VPN-детектор',
    description: 'Доменный роутинг с автопаузой при включённом интернет-VPN.',
  },
  {
    id: 'ru-certs',
    title: 'Сертификаты НУЦ Минцифры РФ',
    description: 'Изолированная криптографическая проверка Госуслуг и российских банков.',
  },
  {
    id: 'password-vault',
    title: 'Сейф паролей Оазиса',
    description: 'AES-256-GCM (scrypt), ручная подстановка по точному origin, затирание ключей при блокировке.',
  },
  {
    id: 'game-mode',
    title: 'Игровой режим HTML5',
    description: 'Заморозка фоновых вкладок, защита Ctrl+W и локальный COOP/COEP сервер.',
  },
  {
    id: 'adblock',
    title: 'Блокировщик рекламы и трекеров',
    description: 'Лёгкий фильтр сетевых запросов с белым списком доменов.',
  },
];

export function ModuleManagerModal({
  modules,
  onToggleModule,
  onClose,
}: ModuleManagerModalProps) {
  const [busyId, setBusyId] = useState<OasisModuleId | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const statusMap = new Map(modules.map((m) => [m.id, m]));

  const handleToggle = async (id: OasisModuleId, nextEnabled: boolean): Promise<void> => {
    setBusyId(id);
    setErrorText(null);
    try {
      await onToggleModule(id, nextEnabled);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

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
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--oasis-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{
                background: 'var(--oasis-accent-soft)',
                color: 'var(--oasis-accent)',
              }}
            >
              <Puzzle className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Менеджер модулей
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
                Отключение реально выгружает модуль, IPC-обработчики, таймеры и оверлеи
              </p>
            </div>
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

        <div className="oasis-scroll flex-1 space-y-2.5 overflow-y-auto p-5">
          {errorText && (
            <div
              className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs"
              style={{
                background: 'var(--oasis-danger-soft)',
                borderColor: 'var(--oasis-danger)',
                color: 'var(--oasis-danger)',
              }}
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorText}</span>
            </div>
          )}

          {ALL_MODULE_CATALOG.map((meta) => {
            const status = statusMap.get(meta.id);
            const registered = Boolean(status);
            const active = Boolean(status?.active);
            const busy = busyId === meta.id;

            return (
              <div
                key={meta.id}
                className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3"
                style={{
                  background: 'var(--oasis-surface)',
                  borderColor: active ? 'var(--oasis-accent)' : 'var(--oasis-border)',
                  opacity: registered ? 1 : 0.72,
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {active ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0"
                        style={{ color: 'var(--oasis-accent)' }}
                      />
                    ) : (
                      <Circle
                        className="h-4 w-4 shrink-0"
                        style={{ color: 'var(--oasis-text-subtle)' }}
                      />
                    )}
                    <span className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                      {meta.title}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                      style={{
                        background: active
                          ? 'var(--oasis-accent-soft)'
                          : 'var(--oasis-surface-hover)',
                        color: active ? 'var(--oasis-accent)' : 'var(--oasis-text-subtle)',
                      }}
                    >
                      {registered ? (active ? 'Активен' : 'Выгружен') : 'Не зарегистрирован'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--oasis-text-muted)' }}>
                    {meta.description}
                  </p>
                  {status?.summary && (
                    <div className="mt-1 text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                      Статус: {status.summary}
                    </div>
                  )}
                  {status?.error && (
                    <div className="mt-1 text-[10px]" style={{ color: 'var(--oasis-danger)' }}>
                      Ошибка: {status.error}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!registered || busy}
                  onClick={() => void handleToggle(meta.id, !active)}
                  className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                  style={{
                    background: active ? 'var(--oasis-accent)' : 'var(--oasis-input)',
                    borderColor: active ? 'var(--oasis-accent)' : 'var(--oasis-border-strong)',
                  }}
                  aria-label={active ? `Отключить ${meta.title}` : `Включить ${meta.title}`}
                >
                  <span
                    className="absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow transition-transform"
                    style={{
                      left: '2px',
                      transform: active ? 'translateX(20px)' : 'translateX(0)',
                    }}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
