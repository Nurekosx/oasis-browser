import type { ITabController } from '../../shared/host-contracts.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import type {
  Disposable,
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';
import { createOcrEngine } from './ocr-engine.ts';
import type {
  OcrEngine,
  OcrEngineMode,
  OcrRequest,
  OcrTranslateResult,
  OcrWorkerFactory,
  VisionTranslateFn,
} from './ocr-engine.ts';
import {
  buildAttachVotAudioScript,
  buildCollectPageTextsScript,
  buildDetachVotAudioScript,
  buildPageRevertScript,
  buildPageTranslateScript,
  buildSetVotSubtitlesVisibleScript,
  buildSetVotVolumesScript,
  buildShowImageOverlayScript,
  buildTranslatorCleanupScript,
  buildTranslatorMountScript,
} from './page-script.ts';
import { createTextTranslator } from './text-engine.ts';
import type {
  AiTranslateFn,
  TextTranslationResult,
  TextTranslator,
} from './text-engine.ts';
import { createVotVideoService, isSupportedVideoUrl } from './vot-video.ts';
import type {
  VotClientFactory,
  VotTranslationResult,
  VotVideoDataResolver,
  VotVideoService,
} from './vot-video.ts';

export interface TranslatorModuleDeps {
  tabs: ITabController;
  visionTranslateFn?: VisionTranslateFn;
  aiTranslateFn?: AiTranslateFn;
  fetchFn?: typeof fetch;
  ocrWorkerFactory?: OcrWorkerFactory;
  votClientFactory?: VotClientFactory;
  votVideoDataResolver?: VotVideoDataResolver;
  minPollDelayMs?: number;
  maxPollDelayMs?: number;
}

export interface TranslateTextPayload {
  text: string;
  sourceLang?: string;
  targetLang?: string;
  useAiFallback?: boolean;
}

export interface TranslatePagePayload {
  sourceLang?: string;
  targetLang?: string;
  maxNodes?: number;
}

export interface TranslatePageResult {
  translatedCount: number;
  sourceLang: string;
  targetLang: string;
  detectedLang?: string;
}

export interface OcrImagePayload extends OcrRequest {
  renderOnPage?: boolean;
}

export interface ToggleVideoPayload {
  action?: 'start' | 'stop' | 'volume' | 'subtitles';
  videoUrl?: string;
  requestLang?: string;
  responseLang?: string;
  originalVolume?: number;
  dubVolume?: number;
  showSubtitles?: boolean;
}

export interface TranslatorDetailedStatus {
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

interface CollectedTextNode {
  id: number;
  text: string;
}

function clamp01(value: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, value));
}

function isHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createTranslatorModule(deps: TranslatorModuleDeps): IOasisModule {
  let active = false;
  let ctxRef: OasisModuleContext | null = null;
  let tabLoadedSub: Disposable | null = null;

  let targetLang = 'ru';
  let pageTranslated = false;
  let videoState: TranslatorDetailedStatus['videoState'] = 'idle';
  let activeVideoUrl = '';
  let activeAudioUrl: string | undefined;
  let videoMessage: string | undefined;
  let subtitleCount = 0;
  let originalVolume = 0.15;
  let dubVolume = 1;
  let showSubtitles = true;

  let textEngine: TextTranslator | null = null;
  let ocrEngine: OcrEngine | null = null;
  let votService: VotVideoService | null = null;

  const buildDetailedStatus = (): TranslatorDetailedStatus => ({
    active,
    targetLang,
    pageTranslated,
    ocrWorkerLoaded: ocrEngine?.isWorkerLoaded() ?? false,
    cacheSize: textEngine?.getCacheSize() ?? 0,
    hasVisionProvider: typeof deps.visionTranslateFn === 'function',
    hasAiTranslateFallback: typeof deps.aiTranslateFn === 'function',
    videoState,
    activeVideoUrl,
    activeAudioUrl,
    videoMessage,
    subtitleCount,
    originalVolume,
    dubVolume,
    showSubtitles,
  });

  const emitVideoStatus = (result: VotTranslationResult): void => {
    videoState = result.status;
    activeVideoUrl = result.videoUrl;
    activeAudioUrl = result.audioUrl;
    videoMessage = result.message;
    subtitleCount = result.subtitles.length;
    ctxRef?.notifyUi('translator:video-status', buildDetailedStatus());
  };

  const mountInActiveTab = async (): Promise<void> => {
    if (!active) {
      return;
    }
    const tab = deps.tabs.getActiveTab();
    if (!tab || !isHttpUrl(tab.url)) {
      return;
    }
    try {
      await deps.tabs.executeInActiveTab(
        buildTranslatorMountScript({
          targetLang,
          defaultOriginalVolume: originalVolume,
          defaultDubVolume: dubVolume,
        }),
      );
    } catch {
      // Ignore transient navigation/crash errors when injecting into tabs.
    }
  };

  const attachReadyVideoInTab = async (result: VotTranslationResult): Promise<void> => {
    if (!active || result.status !== 'ready' || !result.audioUrl) {
      return;
    }
    await mountInActiveTab();
    try {
      await deps.tabs.executeInActiveTab(
        buildAttachVotAudioScript({
          videoUrl: result.videoUrl,
          audioUrl: result.audioUrl,
          originalVolume,
          dubVolume,
          showSubtitles,
        }),
      );
    } catch {
      // Tab may have closed or navigated while audio was loading.
    }
  };

  const ensureEngines = (userDataPath?: string): void => {
    if (!textEngine) {
      textEngine = createTextTranslator({
        defaultSourceLang: 'auto',
        defaultTargetLang: targetLang,
        fetchFn: deps.fetchFn,
        aiTranslateFn: deps.aiTranslateFn,
      });
    }
    if (!ocrEngine) {
      const langCacheDir = userDataPath ? `${userDataPath}\\tesseract-lang` : undefined;
      ocrEngine = createOcrEngine({
        translateBatchFn: (texts, opts) => {
          if (!textEngine) {
            throw new Error('Text translator is not initialized');
          }
          return textEngine.translateBatch(texts, opts);
        },
        visionTranslateFn: deps.visionTranslateFn,
        fetchFn: deps.fetchFn,
        workerFactory: deps.ocrWorkerFactory,
        langCacheDir,
      });
    }
    if (!votService) {
      votService = createVotVideoService({
        clientFactory: deps.votClientFactory,
        videoDataResolver: deps.votVideoDataResolver,
        minPollDelayMs: deps.minPollDelayMs,
        maxPollDelayMs: deps.maxPollDelayMs,
      });
    }
  };

  const handleTranslateText = async (
    payload: string | TranslateTextPayload,
  ): Promise<TextTranslationResult> => {
    ensureEngines(ctxRef?.getUserDataPath());
    const text = typeof payload === 'string' ? payload : (payload?.text ?? '');
    const reqSource = typeof payload === 'string' ? 'auto' : (payload?.sourceLang ?? 'auto');
    const reqTarget = typeof payload === 'string' ? targetLang : (payload?.targetLang ?? targetLang);
    const useAiFallback = typeof payload === 'string' ? true : (payload?.useAiFallback ?? true);
    if (reqTarget) {
      targetLang = reqTarget;
    }
    return textEngine!.translateText(text, {
      sourceLang: reqSource,
      targetLang: reqTarget,
      useAiFallback,
    });
  };

  const handleTranslatePage = async (
    payload?: TranslatePagePayload,
  ): Promise<TranslatePageResult> => {
    ensureEngines(ctxRef?.getUserDataPath());
    const reqSource = payload?.sourceLang ?? 'auto';
    const reqTarget = payload?.targetLang ?? targetLang;
    const maxNodes = payload?.maxNodes ?? 400;
    targetLang = reqTarget;

    await mountInActiveTab();
    const collected = await deps.tabs.executeInActiveTab<CollectedTextNode[]>(
      buildCollectPageTextsScript(maxNodes),
    );
    const nodes = Array.isArray(collected) ? collected : [];
    if (nodes.length === 0) {
      pageTranslated = false;
      return { translatedCount: 0, sourceLang: reqSource, targetLang: reqTarget };
    }

    const translated = await textEngine!.translateBatch(
      nodes.map((node) => node.text),
      { sourceLang: reqSource, targetLang: reqTarget },
    );

    const detectedLang = translated.find((item) => item.detectedLang)?.detectedLang;
    const entries = nodes.map((node, index) => ({
      id: node.id,
      text: translated[index]?.translated ?? node.text,
    }));

    const applied = await deps.tabs.executeInActiveTab<{ count?: number }>(
      buildPageTranslateScript(entries),
    );
    const count = typeof applied?.count === 'number' ? applied.count : entries.length;
    pageTranslated = count > 0;

    return {
      translatedCount: count,
      sourceLang: reqSource,
      targetLang: reqTarget,
      detectedLang,
    };
  };

  const handleRevertPage = async (): Promise<{ reverted: boolean }> => {
    pageTranslated = false;
    try {
      const res = await deps.tabs.executeInActiveTab<{ reverted?: boolean }>(
        buildPageRevertScript(),
      );
      return { reverted: Boolean(res?.reverted) };
    } catch {
      return { reverted: false };
    }
  };

  const handleOcrImage = async (payload: OcrImagePayload): Promise<OcrTranslateResult> => {
    ensureEngines(ctxRef?.getUserDataPath());
    const reqTarget = payload?.targetLang ?? targetLang;
    const engine: OcrEngineMode = payload?.engine ?? 'tesseract';
    const result = await ocrEngine!.recognizeAndTranslate({
      imageUrl: payload?.imageUrl,
      dataUrl: payload?.dataUrl,
      engine,
      langs: payload?.langs ?? 'eng+rus',
      sourceLang: payload?.sourceLang ?? 'auto',
      targetLang: reqTarget,
    });

    if (payload?.renderOnPage !== false && payload?.imageUrl && result.blocks.length > 0) {
      await mountInActiveTab();
      try {
        await deps.tabs.executeInActiveTab(
          buildShowImageOverlayScript({
            imageUrl: payload.imageUrl,
            blocks: result.blocks,
            imageWidth: result.imageWidth,
            imageHeight: result.imageHeight,
          }),
        );
      } catch {
        // Return OCR blocks cleanly to the sidebar even if page overlay injection fails.
      }
    }

    return result;
  };

  const handleToggleVideo = async (
    payload: ToggleVideoPayload = {},
  ): Promise<TranslatorDetailedStatus> => {
    ensureEngines(ctxRef?.getUserDataPath());

    if (typeof payload.originalVolume === 'number') {
      originalVolume = clamp01(payload.originalVolume, originalVolume);
    }
    if (typeof payload.dubVolume === 'number') {
      dubVolume = clamp01(payload.dubVolume, dubVolume);
    }
    if (typeof payload.showSubtitles === 'boolean') {
      showSubtitles = payload.showSubtitles;
    }

    const action = payload.action;
    if (action === 'volume') {
      try {
        await deps.tabs.executeInActiveTab(buildSetVotVolumesScript(originalVolume, dubVolume));
      } catch {
        // Ignore if no active tab.
      }
      return buildDetailedStatus();
    }

    if (action === 'subtitles') {
      try {
        await deps.tabs.executeInActiveTab(buildSetVotSubtitlesVisibleScript(showSubtitles));
      } catch {
        // Ignore if no active tab.
      }
      return buildDetailedStatus();
    }

    const targetUrl = (payload.videoUrl ?? deps.tabs.getActiveTab()?.url ?? '').trim();
    const shouldStop =
      action === 'stop' ||
      (!action && (videoState === 'ready' || videoState === 'waiting') && activeVideoUrl === targetUrl);

    if (shouldStop) {
      votService?.stopAll();
      videoState = 'idle';
      activeAudioUrl = undefined;
      videoMessage = 'Закадровая озвучка остановлена';
      subtitleCount = 0;
      try {
        await deps.tabs.executeInActiveTab(buildDetachVotAudioScript());
      } catch {
        // Ignore if tab closed.
      }
      ctxRef?.notifyUi('translator:video-status', buildDetailedStatus());
      return buildDetailedStatus();
    }

    if (!targetUrl || !isSupportedVideoUrl(targetUrl)) {
      videoState = 'unsupported';
      activeVideoUrl = targetUrl;
      activeAudioUrl = undefined;
      videoMessage = 'Откройте YouTube или другой поддерживаемый видеоплеер';
      subtitleCount = 0;
      ctxRef?.notifyUi('translator:video-status', buildDetailedStatus());
      return buildDetailedStatus();
    }

    votService!.stopAll();
    activeVideoUrl = targetUrl;
    const responseLang = payload.responseLang ?? targetLang;
    const requestLang = payload.requestLang ?? 'en';

    const initial = await votService!.translateVideo(targetUrl, {
      requestLang,
      responseLang,
      pollWaiting: false,
    });
    emitVideoStatus(initial);

    if (initial.status === 'ready') {
      await attachReadyVideoInTab(initial);
    } else if (initial.status === 'waiting') {
      // Continue polling in background with cancellable timers disposed on stop/deactivate.
      void votService!
        .translateVideo(targetUrl, {
          requestLang,
          responseLang,
          pollWaiting: true,
          initialWaitBeforePollSec: initial.remainingTimeSec ?? 3,
          onUpdate: (update) => {
            if (!active) {
              return;
            }
            emitVideoStatus(update);
          },
        })
        .then(async (finalResult) => {
          if (!active) {
            return;
          }
          emitVideoStatus(finalResult);
          if (finalResult.status === 'ready') {
            await attachReadyVideoInTab(finalResult);
          }
        })
        .catch(() => {
          // Errors are already converted to `failed` status inside votService.
        });
    }

    return buildDetailedStatus();
  };

  const cleanup = async (): Promise<void> => {
    active = false;
    pageTranslated = false;
    videoState = 'idle';
    activeAudioUrl = undefined;
    videoMessage = undefined;
    subtitleCount = 0;

    if (tabLoadedSub) {
      const sub = tabLoadedSub;
      tabLoadedSub = null;
      await sub.dispose();
    }

    if (votService) {
      votService.dispose();
      votService = null;
    }

    if (ocrEngine) {
      const engineToDispose = ocrEngine;
      ocrEngine = null;
      await engineToDispose.dispose();
    }

    if (textEngine) {
      textEngine.clearCache();
      textEngine = null;
    }

    try {
      await deps.tabs.executeInActiveTab(buildTranslatorCleanupScript());
    } catch {
      // Tab may already be closed or not ready during shutdown.
    }

    try {
      deps.tabs.broadcastToTabs('oasis:clear-module-overlays', 'translator');
    } catch {
      // Ignore if tab manager is already torn down.
    }

    ctxRef = null;
  };

  return {
    id: 'translator',
    title: 'Переводчик текста, картинок и видео',
    description:
      'Перевод выделенного текста и страниц, локальный OCR (Tesseract v7) / Vision ИИ для картинок и закадровый перевод видео (@vot.js).',
    defaultEnabled: true,

    async activate(ctx: OasisModuleContext): Promise<void> {
      if (active) {
        return;
      }
      active = true;
      ctxRef = ctx;
      targetLang = ctx.getSetting<string>('translatorTargetLang', 'ru');
      ensureEngines(ctx.getUserDataPath());

      ctx.registerIpcHandle(OASIS_IPC.translator.translateText, handleTranslateText);
      ctx.registerIpcHandle(OASIS_IPC.translator.translatePage, handleTranslatePage);
      ctx.registerIpcHandle(OASIS_IPC.translator.revertPage, handleRevertPage);
      ctx.registerIpcHandle(OASIS_IPC.translator.ocrImage, handleOcrImage);
      ctx.registerIpcHandle(OASIS_IPC.translator.toggleVideo, handleToggleVideo);
      ctx.registerIpcHandle(OASIS_IPC.translator.getStatus, () => buildDetailedStatus());

      const sub = deps.tabs.onTabLoaded((tabId, url) => {
        if (!active || !isHttpUrl(url)) {
          return;
        }
        const current = deps.tabs.getActiveTab();
        if (current && current.id === tabId) {
          pageTranslated = false;
          void mountInActiveTab();
        }
      });
      tabLoadedSub = sub;
      ctx.registerDisposable({
        dispose: async (): Promise<void> => {
          await cleanup();
        },
      });

      await mountInActiveTab();
    },

    async deactivate(): Promise<void> {
      await cleanup();
    },

    getStatus(): ModuleStatus {
      const parts: string[] = [];
      if (pageTranslated) {
        parts.push('страница переведена');
      }
      if (videoState === 'ready') {
        parts.push('озвучка видео активна');
      } else if (videoState === 'waiting') {
        parts.push('ожидание VOT');
      }
      if (ocrEngine?.isWorkerLoaded()) {
        parts.push('OCR готов');
      }
      return {
        id: 'translator',
        enabled: active,
        active,
        summary: active
          ? (parts.length > 0 ? `Активен · ${parts.join(', ')}` : `Активен · язык ${targetLang.toUpperCase()}`)
          : 'Отключён',
      };
    },
  };
}
