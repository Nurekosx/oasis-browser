import VOTClient, { videoData as votVideoData } from '@vot.js/node';
import type { VideoData } from '@vot.js/core/types/client';
import type { BaseGetSubtitlesResponse } from '@vot.js/core/types/providers/base';
import type { VideoTranslationResponse } from '@vot.js/core/types/providers/yandex';
import { VideoTranslationStatus } from '@vot.js/core/types/providers/yandex';
import type { RequestLang, ResponseLang } from '@vot.js/shared/types/data';

export type VotResultStatus =
  | 'ready'
  | 'waiting'
  | 'failed'
  | 'session_required'
  | 'unsupported'
  | 'cancelled';

export interface VotSubtitleItem {
  language: string;
  url: string;
  translatedLanguage?: string;
  translatedUrl?: string;
}

export interface VotTranslationResult {
  status: VotResultStatus;
  videoUrl: string;
  videoId?: string;
  audioUrl?: string;
  translationId?: string;
  remainingTimeSec?: number;
  message?: string;
  subtitles: VotSubtitleItem[];
  rawStatus?: number;
}

export interface VotTranslateOptions {
  requestLang?: string;
  responseLang?: string;
  includeSubtitles?: boolean;
  pollWaiting?: boolean;
  initialWaitBeforePollSec?: number;
  maxPollAttempts?: number;
  onUpdate?: (result: VotTranslationResult) => void;
}

export interface MinimalVotClient {
  translateVideo(opts: {
    videoData: VideoData<string>;
    requestLang?: RequestLang;
    responseLang?: ResponseLang;
  }): Promise<VideoTranslationResponse>;
  getSubtitles(opts: {
    videoData: VideoData<string>;
    requestLang?: RequestLang;
  }): Promise<BaseGetSubtitlesResponse>;
}

export type VotClientFactory = (opts: {
  requestLang: RequestLang;
  responseLang: ResponseLang;
}) => MinimalVotClient;

export type VotVideoDataResolver = (url: string) => Promise<VideoData<string>>;

export interface VotVideoServiceDeps {
  clientFactory?: VotClientFactory;
  videoDataResolver?: VotVideoDataResolver;
  minPollDelayMs?: number;
  maxPollDelayMs?: number;
}

export interface VotVideoService {
  translateVideo(url: string, options?: VotTranslateOptions): Promise<VotTranslationResult>;
  stopAll(): void;
  getPendingCount(): number;
  dispose(): void;
}

const DEFAULT_MIN_POLL_DELAY_MS = 2_000;
const DEFAULT_MAX_POLL_DELAY_MS = 15_000;
const DEFAULT_MAX_POLL_ATTEMPTS = 6;

function safeParseHttpUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Checks whether a URL belongs to a video service supported by `@vot.js/node`.
 */
export function isSupportedVideoUrl(rawUrl: string): boolean {
  const parsed = safeParseHttpUrl(rawUrl);
  if (!parsed) {
    return false;
  }
  try {
    return Boolean(votVideoData.getService(parsed.toString()));
  } catch {
    return false;
  }
}

/**
 * Pure synchronous helper extracting a canonical video ID for common platforms
 * (YouTube, Vimeo, RuTube, VK Video, Dailymotion, Twitch).
 */
export function extractVideoId(rawUrl: string): string | null {
  const parsed = safeParseHttpUrl(rawUrl);
  if (!parsed) {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  const pathname = parsed.pathname;

  // YouTube
  if (host === 'youtu.be') {
    const seg = pathname.split('/').filter(Boolean)[0];
    return seg && /^[a-zA-Z0-9_-]{6,}$/.test(seg) ? seg : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    const vParam = parsed.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{6,}$/.test(vParam)) {
      return vParam;
    }
    const ytMatch = /^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{6,})/.exec(pathname);
    return ytMatch ? ytMatch[1] : null;
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vmMatch = /\/(?:video\/)?(\d{5,})/.exec(pathname);
    return vmMatch ? vmMatch[1] : null;
  }

  // RuTube
  if (host === 'rutube.ru') {
    const rtMatch = /\/(?:video|play\/embed)\/([a-f0-9]{16,}|[a-zA-Z0-9_-]{8,})/i.exec(pathname);
    return rtMatch ? rtMatch[1] : null;
  }

  // VK Video
  if (host === 'vk.com' || host === 'vkvideo.ru') {
    const zParam = parsed.searchParams.get('z');
    if (zParam) {
      const zMatch = /(video-?\d+_\d+)/i.exec(zParam);
      if (zMatch) {
        return zMatch[1];
      }
    }
    const vkMatch = /\/(video-?\d+_\d+)/i.exec(pathname);
    return vkMatch ? vkMatch[1] : null;
  }

  // Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const dmMatch = host === 'dai.ly'
      ? /^\/([a-zA-Z0-9]+)/.exec(pathname)
      : /\/video\/([a-zA-Z0-9]+)/.exec(pathname);
    return dmMatch ? dmMatch[1] : null;
  }

  // Twitch VODs
  if (host === 'twitch.tv') {
    const twMatch = /\/videos\/(\d+)/.exec(pathname);
    return twMatch ? twMatch[1] : null;
  }

  return null;
}

/**
 * Pure normalizer converting `@vot.js/core` `VideoTranslationResponse` into
 * a stable Oasis status object.
 */
export function normalizeVotResponse(
  response: VideoTranslationResponse,
  context: {
    videoUrl?: string;
    videoId?: string;
    subtitles?: VotSubtitleItem[];
  } = {},
): VotTranslationResult {
  const videoUrl = context.videoUrl ?? '';
  const subtitles = context.subtitles ?? [];
  const rawStatus = response.status;

  if (response.translated && typeof response.url === 'string' && response.url.length > 0) {
    return {
      status: 'ready',
      videoUrl,
      videoId: context.videoId,
      audioUrl: response.url,
      translationId: response.translationId,
      remainingTimeSec: response.remainingTime,
      message: response.message ?? 'Закадровая озвучка готова',
      subtitles,
      rawStatus,
    };
  }

  if (
    rawStatus === VideoTranslationStatus.WAITING ||
    rawStatus === VideoTranslationStatus.LONG_WAITING ||
    rawStatus === VideoTranslationStatus.AUDIO_REQUESTED ||
    rawStatus === VideoTranslationStatus.PART_CONTENT
  ) {
    return {
      status: 'waiting',
      videoUrl,
      videoId: context.videoId,
      translationId: response.translationId,
      remainingTimeSec: Math.max(0, Number(response.remainingTime) || 0),
      message: response.message ?? 'Перевод видео выполняется…',
      subtitles,
      rawStatus,
    };
  }

  if (rawStatus === VideoTranslationStatus.SESSION_REQUIRED) {
    return {
      status: 'session_required',
      videoUrl,
      videoId: context.videoId,
      translationId: response.translationId,
      message: response.message ?? 'Для этого видео требуется сессия сервиса перевода',
      subtitles,
      rawStatus,
    };
  }

  return {
    status: 'failed',
    videoUrl,
    videoId: context.videoId,
    translationId: response.translationId,
    message: response.message ?? 'Не удалось получить закадровый перевод для этого видео',
    subtitles,
    rawStatus,
  };
}

function defaultClientFactory(opts: {
  requestLang: RequestLang;
  responseLang: ResponseLang;
}): MinimalVotClient {
  const client = new VOTClient({
    requestLang: opts.requestLang,
    responseLang: opts.responseLang,
  });
  return client as unknown as MinimalVotClient;
}

function normalizeSubtitles(res: BaseGetSubtitlesResponse | null): VotSubtitleItem[] {
  if (!res || !Array.isArray(res.subtitles)) {
    return [];
  }
  return res.subtitles
    .filter((item) => item && typeof item.url === 'string' && item.url.length > 0)
    .map((item) => ({
      language: item.language,
      url: item.url,
      translatedLanguage: item.translatedLanguage || undefined,
      translatedUrl: item.translatedUrl || undefined,
    }));
}

export function createVotVideoService(deps: VotVideoServiceDeps = {}): VotVideoService {
  const clientFactory = deps.clientFactory ?? defaultClientFactory;
  const videoDataResolver =
    deps.videoDataResolver ??
    ((url: string): Promise<VideoData<string>> => votVideoData.getVideoData(url) as Promise<VideoData<string>>);
  const minPollDelayMs = deps.minPollDelayMs ?? DEFAULT_MIN_POLL_DELAY_MS;
  const maxPollDelayMs = deps.maxPollDelayMs ?? DEFAULT_MAX_POLL_DELAY_MS;

  const activeTimers = new Set<ReturnType<typeof setTimeout>>();
  const activeCancelFns = new Set<() => void>();
  let clientCache: { key: string; client: MinimalVotClient } | null = null;
  let disposed = false;

  const getClient = (requestLang: RequestLang, responseLang: ResponseLang): MinimalVotClient => {
    const key = `${requestLang}->${responseLang}`;
    if (!clientCache || clientCache.key !== key) {
      clientCache = {
        key,
        client: clientFactory({ requestLang, responseLang }),
      };
    }
    return clientCache.client;
  };

  const cancellableWait = (ms: number): Promise<boolean> => {
    if (disposed) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timerId = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        activeTimers.delete(timerId);
        activeCancelFns.delete(cancel);
        resolve(!disposed);
      }, ms);

      const cancel = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timerId);
        activeTimers.delete(timerId);
        activeCancelFns.delete(cancel);
        resolve(false);
      };

      activeTimers.add(timerId);
      activeCancelFns.add(cancel);
    });
  };

  const stopAll = (): void => {
    for (const timerId of activeTimers) {
      clearTimeout(timerId);
    }
    activeTimers.clear();
    const cancels = Array.from(activeCancelFns);
    activeCancelFns.clear();
    for (const cancel of cancels) {
      cancel();
    }
  };

  const translateVideo = async (
    url: string,
    options: VotTranslateOptions = {},
  ): Promise<VotTranslationResult> => {
    if (disposed) {
      return {
        status: 'cancelled',
        videoUrl: url,
        message: 'Модуль переводчика отключён',
        subtitles: [],
      };
    }

    if (!isSupportedVideoUrl(url)) {
      return {
        status: 'unsupported',
        videoUrl: url,
        videoId: extractVideoId(url) ?? undefined,
        message: 'Этот сайт не поддерживается движком закадрового перевода VOT',
        subtitles: [],
      };
    }

    const requestLang = (options.requestLang ?? 'en') as RequestLang;
    const responseLang = (options.responseLang ?? 'ru') as ResponseLang;
    const includeSubtitles = options.includeSubtitles ?? true;
    const pollWaiting = options.pollWaiting ?? true;
    const maxPollAttempts = options.maxPollAttempts ?? DEFAULT_MAX_POLL_ATTEMPTS;

    let resolvedData: VideoData<string>;
    try {
      resolvedData = await videoDataResolver(url);
    } catch (err) {
      return {
        status: 'failed',
        videoUrl: url,
        videoId: extractVideoId(url) ?? undefined,
        message: err instanceof Error ? err.message : String(err),
        subtitles: [],
      };
    }

    if (disposed) {
      return {
        status: 'cancelled',
        videoUrl: url,
        videoId: resolvedData.videoId,
        message: 'Ожидание перевода отменено',
        subtitles: [],
      };
    }

    const client = getClient(requestLang, responseLang);
    let subtitles: VotSubtitleItem[] = [];
    if (includeSubtitles) {
      try {
        const subRes = await client.getSubtitles({ videoData: resolvedData, requestLang });
        subtitles = normalizeSubtitles(subRes);
      } catch {
        // Subtitles are optional and should not block voiceover translation.
      }
    }

    if (typeof options.initialWaitBeforePollSec === 'number' && pollWaiting) {
      const initDelayMs = Math.max(
        minPollDelayMs,
        Math.min(maxPollDelayMs, options.initialWaitBeforePollSec * 1_000),
      );
      const shouldStart = await cancellableWait(initDelayMs);
      if (!shouldStart) {
        return {
          status: 'cancelled',
          videoUrl: url,
          videoId: resolvedData.videoId,
          message: 'Ожидание перевода отменено',
          subtitles,
        };
      }
    }

    let attempt = 0;
    while (!disposed) {
      attempt += 1;
      let rawResponse: VideoTranslationResponse;
      try {
        rawResponse = await client.translateVideo({
          videoData: resolvedData,
          requestLang,
          responseLang,
        });
      } catch (err) {
        return {
          status: 'failed',
          videoUrl: url,
          videoId: resolvedData.videoId,
          message: err instanceof Error ? err.message : String(err),
          subtitles,
        };
      }

      const normalized = normalizeVotResponse(rawResponse, {
        videoUrl: url,
        videoId: resolvedData.videoId,
        subtitles,
      });
      options.onUpdate?.(normalized);

      if (normalized.status !== 'waiting' || !pollWaiting || attempt >= maxPollAttempts) {
        return normalized;
      }

      const requestedDelayMs = (normalized.remainingTimeSec ?? 3) * 1_000;
      const delayMs = Math.max(minPollDelayMs, Math.min(maxPollDelayMs, requestedDelayMs));
      const shouldContinue = await cancellableWait(delayMs);
      if (!shouldContinue) {
        return {
          ...normalized,
          status: 'cancelled',
          message: 'Ожидание перевода отменено',
        };
      }
    }

    return {
      status: 'cancelled',
      videoUrl: url,
      videoId: resolvedData.videoId,
      message: 'Ожидание перевода отменено',
      subtitles,
    };
  };

  return {
    translateVideo,
    stopAll,
    getPendingCount: (): number => activeTimers.size,
    dispose: (): void => {
      disposed = true;
      stopAll();
      clientCache = null;
    },
  };
}
