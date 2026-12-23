import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent } from 'react';
import {
  Check,
  Copy,
  FileImage,
  Languages,
  Loader2,
  Play,
  RotateCcw,
  ScanText,
  Square,
  Subtitles,
  Volume2,
} from 'lucide-react';
import { OASIS_IPC } from '../../../shared/ipc-channels.ts';

interface TextResultState {
  text: string;
  detectedLang?: string;
  provider?: string;
  cached?: boolean;
}

interface OcrBlockItem {
  text: string;
  translatedText: string;
  confidence: number;
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

interface OcrResultState {
  engine: 'tesseract' | 'vision';
  imageWidth: number;
  imageHeight: number;
  fullText: string;
  translatedFullText: string;
  blocks: OcrBlockItem[];
}

interface TranslatorStatusResponse {
  active: boolean;
  targetLang: string;
  pageTranslated: boolean;
  ocrWorkerLoaded: boolean;
  cacheSize: number;
  hasVisionProvider: boolean;
  hasAiTranslateFallback: boolean;
  videoState: 'idle' | 'waiting' | 'ready' | 'failed' | 'session_required' | 'unsupported' | 'cancelled';
  activeVideoUrl: string;
  activeAudioUrl?: string;
  videoMessage?: string;
  subtitleCount: number;
  originalVolume: number;
  dubVolume: number;
  showSubtitles: boolean;
}

interface TabListItem {
  id: string;
  url: string;
  active: boolean;
}

const TARGET_LANGS = [
  { code: 'ru', label: 'Русский (RU)' },
  { code: 'en', label: 'English (EN)' },
  { code: 'de', label: 'Deutsch (DE)' },
  { code: 'fr', label: 'Français (FR)' },
  { code: 'es', label: 'Español (ES)' },
  { code: 'zh', label: '中文 (ZH)' },
  { code: 'ja', label: '日本語 (JA)' },
];

const VIDEO_STATUS_LABELS: Record<TranslatorStatusResponse['videoState'], string> = {
  idle: 'Не активна',
  waiting: 'В очереди…',
  ready: 'Озвучка готова',
  failed: 'Ошибка',
  session_required: 'Нужна сессия',
  unsupported: 'Не поддерживается',
  cancelled: 'Остановлена',
};

export function TranslatorSidebarPanel() {
  const [targetLang, setTargetLang] = useState('ru');
  const [pageBusy, setPageBusy] = useState(false);
  const [pageTranslated, setPageTranslated] = useState(false);
  const [pageMessage, setPageMessage] = useState('');

  const [inputText, setInputText] = useState('');
  const [textBusy, setTextBusy] = useState(false);
  const [textResult, setTextResult] = useState<TextResultState | null>(null);
  const [textError, setTextError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [ocrEngine, setOcrEngine] = useState<'tesseract' | 'vision'>('tesseract');
  const [hasVisionProvider, setHasVisionProvider] = useState(false);
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [ocrResult, setOcrResult] = useState<OcrResultState | null>(null);
  const [ocrShowTranslated, setOcrShowTranslated] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [videoUrl, setVideoUrl] = useState('');
  const [videoState, setVideoState] = useState<TranslatorStatusResponse['videoState']>('idle');
  const [videoMessage, setVideoMessage] = useState('');
  const [subtitleCount, setSubtitleCount] = useState(0);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [originalVolume, setOriginalVolume] = useState(0.15);
  const [dubVolume, setDubVolume] = useState(1);
  const [videoBusy, setVideoBusy] = useState(false);

  const applyVideoStatus = useCallback((status: TranslatorStatusResponse | null | undefined) => {
    if (!status) {
      return;
    }
    setPageTranslated(Boolean(status.pageTranslated));
    setHasVisionProvider(Boolean(status.hasVisionProvider));
    setVideoState(status.videoState);
    if (status.activeVideoUrl) {
      setVideoUrl(status.activeVideoUrl);
    }
    setVideoMessage(status.videoMessage ?? '');
    setSubtitleCount(status.subtitleCount ?? 0);
    setShowSubtitles(status.showSubtitles ?? true);
    if (typeof status.originalVolume === 'number') {
      setOriginalVolume(status.originalVolume);
    }
    if (typeof status.dubVolume === 'number') {
      setDubVolume(status.dubVolume);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadInitial = async () => {
      try {
        const status = await window.oasis.invoke<TranslatorStatusResponse>(
          OASIS_IPC.translator.getStatus,
        );
        if (mounted && status) {
          applyVideoStatus(status);
          if (status.targetLang) {
            setTargetLang(status.targetLang);
          }
        }
      } catch {
        // Module may be disabled.
      }
      try {
        const tabs = await window.oasis.invoke<TabListItem[]>(OASIS_IPC.tabs.list);
        const active = Array.isArray(tabs) ? tabs.find((t) => t.active) : undefined;
        if (mounted && active && /^https?:\/\//i.test(active.url)) {
          setVideoUrl((prev) => prev || active.url);
        }
      } catch {
        // Ignore if tabs API unavailable in preview.
      }
    };
    void loadInitial();
    const unsubVideo = window.oasis.on(OASIS_IPC.translator.videoStatus, (payload) => {
      applyVideoStatus(payload as TranslatorStatusResponse | null | undefined);
    });
    return () => {
      mounted = false;
      unsubVideo();
    };
  }, [applyVideoStatus]);

  const copyText = async (id: string, value: string) => {
    if (!value) {
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1500);
    } catch {
      // Clipboard API may be blocked outside user gesture.
    }
  };

  const handleTranslatePage = async () => {
    setPageBusy(true);
    setPageMessage('');
    try {
      const res = await window.oasis.invoke<{ translatedCount: number }>(
        OASIS_IPC.translator.translatePage,
        { targetLang },
      );
      setPageTranslated((res?.translatedCount ?? 0) > 0);
      setPageMessage(
        res?.translatedCount > 0
          ? `Переведено блоков: ${res.translatedCount}`
          : 'На странице нет текстовых блоков для перевода',
      );
    } catch (err) {
      setPageMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setPageBusy(false);
    }
  };

  const handleRevertPage = async () => {
    setPageBusy(true);
    setPageMessage('');
    try {
      await window.oasis.invoke(OASIS_IPC.translator.revertPage);
      setPageTranslated(false);
      setPageMessage('Восстановлен оригинал страницы');
    } catch (err) {
      setPageMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setPageBusy(false);
    }
  };

  const handleTranslateText = async () => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      return;
    }
    setTextBusy(true);
    setTextError('');
    try {
      const res = await window.oasis.invoke<TextResultState>(
        OASIS_IPC.translator.translateText,
        { text: inputText, targetLang },
      );
      setTextResult(res);
    } catch (err) {
      setTextError(err instanceof Error ? err.message : String(err));
    } finally {
      setTextBusy(false);
    }
  };

  const runOcrDataUrl = async (dataUrl: string) => {
    setOcrPreviewUrl(dataUrl);
    setOcrBusy(true);
    setOcrError('');
    setOcrResult(null);
    try {
      const res = await window.oasis.invoke<OcrResultState>(OASIS_IPC.translator.ocrImage, {
        dataUrl,
        engine: ocrEngine,
        targetLang,
        renderOnPage: false,
      });
      setOcrResult(res);
      setOcrShowTranslated(true);
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : String(err));
    } finally {
      setOcrBusy(false);
    }
  };

  const readFileAsDataUrl = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void runOcrDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const items = event.clipboardData?.items;
    if (!items) {
      return;
    }
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          readFileAsDataUrl(file);
          return;
        }
      }
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      readFileAsDataUrl(file);
    }
    event.target.value = '';
  };

  const handleStartStopVideo = async (action: 'start' | 'stop') => {
    setVideoBusy(true);
    try {
      const status = await window.oasis.invoke<TranslatorStatusResponse>(
        OASIS_IPC.translator.toggleVideo,
        {
          action,
          videoUrl: videoUrl.trim(),
          responseLang: targetLang,
          originalVolume,
          dubVolume,
          showSubtitles,
        },
      );
      applyVideoStatus(status);
    } catch (err) {
      setVideoState('failed');
      setVideoMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setVideoBusy(false);
    }
  };

  const updateVolumes = (nextOriginal: number, nextDub: number) => {
    setOriginalVolume(nextOriginal);
    setDubVolume(nextDub);
    void window.oasis
      .invoke(OASIS_IPC.translator.toggleVideo, {
        action: 'volume',
        originalVolume: nextOriginal,
        dubVolume: nextDub,
      })
      .catch(() => {});
  };

  const toggleSubtitles = () => {
    const next = !showSubtitles;
    setShowSubtitles(next);
    void window.oasis
      .invoke(OASIS_IPC.translator.toggleVideo, {
        action: 'subtitles',
        showSubtitles: next,
      })
      .catch(() => {});
  };

  const videoActive = videoState === 'ready' || videoState === 'waiting';

  return (
    <div className="oasis-fade-in flex flex-col gap-3" onPaste={handlePaste}>
      {/* Page translation card */}
      <section
        className="flex flex-col gap-2.5 rounded-2xl border p-3.5"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{
                background: 'var(--oasis-accent-soft)',
                color: 'var(--oasis-accent)',
              }}
            >
              <Languages className="h-4 w-4" />
            </span>
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                Перевод страницы
              </div>
              <div className="text-[10.5px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                С сохранением HTML-разметки
              </div>
            </div>
          </div>

          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="rounded-lg border px-2 py-1 text-[11px] font-medium outline-none"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
              color: 'var(--oasis-text)',
            }}
          >
            {TARGET_LANGS.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pageBusy}
            onClick={() => void handleTranslatePage()}
            className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-[11.5px] font-semibold transition-opacity disabled:opacity-60"
            style={{
              background: 'var(--oasis-accent)',
              color: 'var(--oasis-accent-text)',
            }}
          >
            {pageBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Languages className="h-3.5 w-3.5" />
            )}
            <span>Перевести страницу</span>
          </button>

          <button
            type="button"
            disabled={pageBusy}
            onClick={() => void handleRevertPage()}
            className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-[11.5px] font-medium transition-colors disabled:opacity-60"
            style={{
              background: pageTranslated ? 'var(--oasis-accent-soft)' : 'transparent',
              borderColor: 'var(--oasis-border-strong)',
              color: pageTranslated ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Показать оригинал</span>
          </button>
        </div>

        {pageMessage && (
          <div className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
            {pageMessage}
          </div>
        )}
      </section>

      {/* Manual text translation */}
      <section
        className="flex flex-col gap-2 rounded-2xl border p-3.5"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
        }}
      >
        <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
          Ручной перевод текста
        </div>

        <textarea
          rows={3}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleTranslateText();
            }
          }}
          placeholder="Вставьте фразу или абзац… (Ctrl+Enter для перевода)"
          className="w-full resize-none rounded-xl border px-2.5 py-2 text-xs outline-none"
          style={{
            background: 'var(--oasis-input)',
            borderColor: 'var(--oasis-border)',
            color: 'var(--oasis-text)',
          }}
        />

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={textBusy || !inputText.trim()}
            onClick={() => void handleTranslateText()}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[11.5px] font-semibold disabled:opacity-50"
            style={{
              background: 'var(--oasis-accent)',
              color: 'var(--oasis-accent-text)',
            }}
          >
            {textBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Перевести</span>
          </button>

          {inputText && (
            <button
              type="button"
              onClick={() => {
                setInputText('');
                setTextResult(null);
                setTextError('');
              }}
              className="cursor-pointer text-[11px]"
              style={{ color: 'var(--oasis-text-subtle)' }}
            >
              Очистить
            </button>
          )}
        </div>

        {textError && (
          <div
            className="rounded-lg px-2.5 py-1.5 text-[11px]"
            style={{ background: 'var(--oasis-danger-soft)', color: 'var(--oasis-danger)' }}
          >
            {textError}
          </div>
        )}

        {textResult && (
          <div
            className="flex flex-col gap-1.5 rounded-xl border p-2.5"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div className="flex items-center justify-between text-[10.5px]">
              <span style={{ color: 'var(--oasis-text-subtle)' }}>
                {textResult.detectedLang
                  ? `Определён: ${textResult.detectedLang.toUpperCase()}`
                  : 'Перевод'}
                {textResult.cached ? ' · из кэша' : ''}
              </span>
              <button
                type="button"
                onClick={() => void copyText('manual', textResult.text)}
                className="flex cursor-pointer items-center gap-1"
                style={{ color: 'var(--oasis-accent)' }}
              >
                {copiedId === 'manual' ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedId === 'manual' ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
            <div
              className="select-text whitespace-pre-wrap text-xs leading-relaxed"
              style={{ color: 'var(--oasis-text)' }}
            >
              {textResult.text}
            </div>
          </div>
        )}
      </section>

      {/* OCR translation */}
      <section
        className="flex flex-col gap-2.5 rounded-2xl border p-3.5"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
            <ScanText className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
            <span>OCR-перевод картинок</span>
          </div>

          <div
            className="flex rounded-lg border p-0.5 text-[10.5px]"
            style={{
              background: 'var(--oasis-input)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setOcrEngine('tesseract')}
              className="cursor-pointer rounded-md px-2 py-0.5 font-medium"
              style={{
                background: ocrEngine === 'tesseract' ? 'var(--oasis-accent-soft)' : 'transparent',
                color: ocrEngine === 'tesseract' ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
              }}
            >
              Tesseract
            </button>
            <button
              type="button"
              onClick={() => setOcrEngine('vision')}
              title={hasVisionProvider ? 'Vision ИИ подключён' : 'Подключите провайдер ИИ в настройках'}
              className="cursor-pointer rounded-md px-2 py-0.5 font-medium"
              style={{
                background: ocrEngine === 'vision' ? 'var(--oasis-accent-soft)' : 'transparent',
                color: ocrEngine === 'vision' ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
              }}
            >
              Vision ИИ
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />

        <button
          type="button"
          disabled={ocrBusy}
          onClick={() => fileInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-3 py-3 text-center transition-colors disabled:opacity-60"
          style={{
            borderColor: 'var(--oasis-border-strong)',
            background: 'var(--oasis-input)',
            color: 'var(--oasis-text-muted)',
          }}
        >
          {ocrBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--oasis-accent)' }} />
          ) : (
            <FileImage className="h-4 w-4" style={{ color: 'var(--oasis-accent)' }} />
          )}
          <span className="text-[11.5px] font-medium" style={{ color: 'var(--oasis-text)' }}>
            {ocrBusy ? 'Распознавание…' : 'Вставьте скриншот (Ctrl+V) или выберите файл'}
          </span>
          <span className="text-[10.5px]" style={{ color: 'var(--oasis-text-subtle)' }}>
            PNG, JPEG, WebP, BMP · до 15 МБ
          </span>
        </button>

        {ocrError && (
          <div
            className="rounded-lg px-2.5 py-1.5 text-[11px]"
            style={{ background: 'var(--oasis-danger-soft)', color: 'var(--oasis-danger)' }}
          >
            {ocrError}
          </div>
        )}

        {ocrPreviewUrl && (
          <div className="flex flex-col gap-2">
            <div className="relative overflow-hidden rounded-xl border" style={{ borderColor: 'var(--oasis-border)' }}>
              <img
                src={ocrPreviewUrl}
                alt="OCR preview"
                className="block max-h-48 w-full object-contain"
                style={{ background: 'var(--oasis-bg)' }}
              />
              {ocrShowTranslated &&
                ocrResult?.blocks.map((block, idx) => (
                  <div
                    key={idx}
                    title={block.text}
                    className="absolute flex items-center justify-center overflow-hidden rounded px-0.5 text-center text-[9px] font-semibold leading-tight"
                    style={{
                      left: `${(block.box.x * 100).toFixed(2)}%`,
                      top: `${(block.box.y * 100).toFixed(2)}%`,
                      width: `${(block.box.width * 100).toFixed(2)}%`,
                      height: `${(block.box.height * 100).toFixed(2)}%`,
                      background: 'rgba(247, 251, 246, 0.92)',
                      color: '#1f2e26',
                    }}
                  >
                    {block.translatedText}
                  </div>
                ))}
            </div>

            {ocrResult && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => setOcrShowTranslated((prev) => !prev)}
                    className="cursor-pointer rounded-md px-2 py-0.5 font-medium"
                    style={{
                      background: 'var(--oasis-accent-soft)',
                      color: 'var(--oasis-accent)',
                    }}
                  >
                    {ocrShowTranslated ? 'Показать оригинал' : 'Показать перевод'}
                  </button>

                  {ocrResult.translatedFullText && (
                    <button
                      type="button"
                      onClick={() => void copyText('ocr', ocrResult.translatedFullText)}
                      className="flex cursor-pointer items-center gap-1"
                      style={{ color: 'var(--oasis-accent)' }}
                    >
                      {copiedId === 'ocr' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedId === 'ocr' ? 'Готово' : 'Копировать'}</span>
                    </button>
                  )}
                </div>

                {ocrResult.translatedFullText ? (
                  <div
                    className="oasis-scroll max-h-28 select-text overflow-y-auto whitespace-pre-wrap rounded-xl border p-2 text-[11.5px] leading-snug"
                    style={{
                      background: 'var(--oasis-input)',
                      borderColor: 'var(--oasis-border)',
                      color: 'var(--oasis-text)',
                    }}
                  >
                    {ocrShowTranslated ? ocrResult.translatedFullText : ocrResult.fullText}
                  </div>
                ) : (
                  <div className="text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                    Текст на изображении не найден.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Video voiceover (VOT) */}
      <section
        className="flex flex-col gap-2.5 rounded-2xl border p-3.5"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
            <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
            <span>Озвучка видео (VOT)</span>
          </div>

          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{
              background:
                videoState === 'ready'
                  ? 'var(--oasis-accent-soft)'
                  : videoState === 'waiting'
                    ? 'var(--oasis-warn-soft)'
                    : videoState === 'failed' || videoState === 'unsupported'
                      ? 'var(--oasis-danger-soft)'
                      : 'var(--oasis-surface-hover)',
              color:
                videoState === 'ready'
                  ? 'var(--oasis-accent)'
                  : videoState === 'waiting'
                    ? 'var(--oasis-warn)'
                    : videoState === 'failed' || videoState === 'unsupported'
                      ? 'var(--oasis-danger)'
                      : 'var(--oasis-text-muted)',
            }}
          >
            {VIDEO_STATUS_LABELS[videoState]}
          </span>
        </div>

        <input
          type="url"
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=..."
          className="h-8 w-full rounded-xl border px-2.5 text-[11.5px] outline-none"
          style={{
            background: 'var(--oasis-input)',
            borderColor: 'var(--oasis-border)',
            color: 'var(--oasis-text)',
          }}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={videoBusy}
            onClick={() => void handleStartStopVideo(videoActive ? 'stop' : 'start')}
            className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-[11.5px] font-semibold disabled:opacity-60"
            style={{
              background: videoActive ? 'var(--oasis-danger-soft)' : 'var(--oasis-accent)',
              color: videoActive ? 'var(--oasis-danger)' : 'var(--oasis-accent-text)',
            }}
          >
            {videoBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : videoActive ? (
              <Square className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span>{videoActive ? 'Остановить' : 'Включить озвучку'}</span>
          </button>

          <button
            type="button"
            onClick={toggleSubtitles}
            title="Переключить субтитры"
            className="flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-[11px] font-medium"
            style={{
              background: showSubtitles ? 'var(--oasis-accent-soft)' : 'transparent',
              borderColor: 'var(--oasis-border)',
              color: showSubtitles ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
            }}
          >
            <Subtitles className="h-3.5 w-3.5" />
            <span>{subtitleCount > 0 ? `(${subtitleCount})` : 'Субт.'}</span>
          </button>
        </div>

        <div className="flex flex-col gap-2 pt-0.5">
          <label className="flex flex-col gap-1 text-[11px]">
            <div className="flex justify-between" style={{ color: 'var(--oasis-text-muted)' }}>
              <span>Громкость оригинала</span>
              <span>{Math.round(originalVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(originalVolume * 100)}
              onChange={(e) => updateVolumes(Number(e.target.value) / 100, dubVolume)}
              className="h-1.5 w-full cursor-pointer accent-[#44725c]"
            />
          </label>

          <label className="flex flex-col gap-1 text-[11px]">
            <div className="flex justify-between" style={{ color: 'var(--oasis-text-muted)' }}>
              <span>Громкость озвучки</span>
              <span>{Math.round(dubVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(dubVolume * 100)}
              onChange={(e) => updateVolumes(originalVolume, Number(e.target.value) / 100)}
              className="h-1.5 w-full cursor-pointer accent-[#44725c]"
            />
          </label>
        </div>

        {videoMessage && (
          <div className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
            {videoMessage}
          </div>
        )}
      </section>
    </div>
  );
}

export default TranslatorSidebarPanel;
