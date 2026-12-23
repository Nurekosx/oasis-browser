export interface TranslateOptions {
  sourceLang?: string;
  targetLang?: string;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  aiTranslateFn?: AiTranslateFn;
  useAiFallback?: boolean;
}

export type AiTranslateFn = (
  texts: string[],
  sourceLang: string,
  targetLang: string,
  signal?: AbortSignal,
) => Promise<string[]>;

export interface TranslationItemResult {
  original: string;
  translated: string;
  detectedLang?: string;
  cached: boolean;
  provider: 'gtx' | 'ai' | 'passthrough';
}

export interface TextTranslationResult {
  text: string;
  detectedLang?: string;
  sourceLang: string;
  targetLang: string;
  cached: boolean;
  provider: 'gtx' | 'ai' | 'passthrough';
}

export interface TextTranslatorOptions {
  defaultSourceLang?: string;
  defaultTargetLang?: string;
  maxCacheEntries?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  aiTranslateFn?: AiTranslateFn;
}

export interface TextTranslator {
  translateText(text: string, options?: TranslateOptions): Promise<TextTranslationResult>;
  translateBatch(texts: string[], options?: TranslateOptions): Promise<TranslationItemResult[]>;
  clearCache(): void;
  getCacheSize(): number;
}

interface CacheEntry {
  translated: string;
  detectedLang?: string;
  provider: 'gtx' | 'ai';
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_CACHE_ENTRIES = 2_000;
const DEFAULT_MAX_CHUNK_CHARS = 1_200;
const DEFAULT_MAX_CHUNK_ITEMS = 25;
const MAX_CONCURRENT_FALLBACK_ITEMS = 4;

const GTX_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';

const sharedCache = new Map<string, CacheEntry>();

function normalizeLang(lang: string | undefined, fallback: string): string {
  const cleaned = (lang ?? '').trim().toLowerCase();
  if (!cleaned) {
    return fallback;
  }
  return cleaned.replace(/[^a-z0-9_-]/g, '') || fallback;
}

function makeCacheKey(sourceLang: string, targetLang: string, text: string): string {
  return `${sourceLang}->${targetLang}:${text}`;
}

function makeBatchSeparator(index: number): string {
  return `\n\n___OASIS_${index}___\n\n`;
}

function setBoundedCache(
  cache: Map<string, CacheEntry>,
  key: string,
  value: CacheEntry,
  maxEntries: number,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

/**
 * Restores the exact leading and trailing whitespace of `original`
 * around the trimmed `translated` string.
 */
export function preserveEdgeWhitespace(original: string, translated: string): string {
  if (original.length === 0) {
    return translated;
  }
  const trimmedOriginal = original.trim();
  if (trimmedOriginal.length === 0) {
    return original;
  }
  const leadingMatch = original.match(/^\s*/);
  const trailingMatch = original.match(/\s*$/);
  const leading = leadingMatch ? leadingMatch[0] : '';
  const trailing = trailingMatch ? trailingMatch[0] : '';
  return `${leading}${translated.trim()}${trailing}`;
}

/**
 * Groups texts into bounded batches suitable for single translation requests,
 * keeping separator overhead inside `maxChars` whenever possible.
 */
export function chunkTexts(
  texts: string[],
  maxChars = DEFAULT_MAX_CHUNK_CHARS,
  maxItems = DEFAULT_MAX_CHUNK_ITEMS,
): string[][] {
  if (texts.length === 0) {
    return [];
  }

  const safeMaxChars = Math.max(1, maxChars);
  const safeMaxItems = Math.max(1, maxItems);
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentLength = 0;

  for (const item of texts) {
    const sepOverhead = current.length > 0 ? makeBatchSeparator(current.length).length : 0;
    const itemLength = item.length;
    const wouldExceedChars = current.length > 0 && currentLength + sepOverhead + itemLength > safeMaxChars;
    const wouldExceedItems = current.length >= safeMaxItems;

    if (wouldExceedChars || wouldExceedItems) {
      chunks.push(current);
      current = [];
      currentLength = 0;
    }

    current.push(item);
    currentLength += (current.length > 1 ? makeBatchSeparator(current.length - 1).length : 0) + itemLength;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

export function shouldSkipTranslation(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return true;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return true;
  }
  // Keep pure numbers, dates, timestamps, currency symbols, and punctuation untouched.
  if (!/[\p{L}]/u.test(trimmed)) {
    return true;
  }
  return false;
}

function createTimedSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`Translation request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  const onExternalAbort = (): void => {
    controller.abort(externalSignal?.reason ?? new Error('Translation request aborted'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: (): void => {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function parseGtxResponse(payload: unknown): { translated: string; detectedLang?: string } {
  if (!Array.isArray(payload)) {
    throw new Error('Unexpected translation endpoint response format');
  }

  const segments = payload[0];
  let translated = '';
  if (Array.isArray(segments)) {
    for (const seg of segments) {
      if (Array.isArray(seg) && typeof seg[0] === 'string') {
        translated += seg[0];
      }
    }
  }

  const detectedLang = typeof payload[2] === 'string' && payload[2].length > 0 ? payload[2] : undefined;
  return { translated, detectedLang };
}

function splitBatchResponse(combined: string, expectedCount: number): string[] | null {
  if (expectedCount <= 1) {
    return [combined];
  }

  const parts: string[] = [];
  let cursor = 0;

  for (let i = 0; i < expectedCount - 1; i += 1) {
    const markerRe = new RegExp(`\\s*_{2,}\\s*OASIS_${i}\\s*_{2,}\\s*`, 'i');
    const slice = combined.slice(cursor);
    const match = markerRe.exec(slice);
    if (!match) {
      return null;
    }
    parts.push(slice.slice(0, match.index));
    cursor += match.index + match[0].length;
  }

  parts.push(combined.slice(cursor));
  return parts;
}

async function fetchGtxString(
  query: string,
  sourceLang: string,
  targetLang: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<{ translated: string; detectedLang?: string }> {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: sourceLang,
    tl: targetLang,
    dt: 't',
    q: query,
  });

  const { signal, cleanup } = createTimedSignal(timeoutMs, externalSignal);
  try {
    const usePost = query.length > 1_400;
    const response = usePost
      ? await fetchFn(`${GTX_ENDPOINT}?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: new URLSearchParams({ q: query }).toString(),
          signal,
        })
      : await fetchFn(`${GTX_ENDPOINT}?${params.toString()}`, {
          method: 'GET',
          signal,
        });

    if (!response.ok) {
      throw new Error(`Translation endpoint returned HTTP ${response.status}`);
    }

    const data: unknown = await response.json();
    return parseGtxResponse(data);
  } finally {
    cleanup();
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

async function translateChunkWithGtx(
  chunk: string[],
  sourceLang: string,
  targetLang: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ translations: string[]; detectedLang?: string }> {
  if (chunk.length === 1) {
    const single = await fetchGtxString(chunk[0], sourceLang, targetLang, fetchFn, timeoutMs, signal);
    return {
      translations: [single.translated],
      detectedLang: single.detectedLang,
    };
  }

  let combined = '';
  for (let i = 0; i < chunk.length; i += 1) {
    if (i > 0) {
      combined += makeBatchSeparator(i - 1);
    }
    combined += chunk[i];
  }

  const batchResponse = await fetchGtxString(combined, sourceLang, targetLang, fetchFn, timeoutMs, signal);
  const split = splitBatchResponse(batchResponse.translated, chunk.length);
  if (split && split.length === chunk.length) {
    return {
      translations: split,
      detectedLang: batchResponse.detectedLang,
    };
  }

  // Fallback when delimiter got altered or dropped by the service.
  let detectedLang = batchResponse.detectedLang;
  const translations = await mapWithConcurrency(
    chunk,
    MAX_CONCURRENT_FALLBACK_ITEMS,
    async (item) => {
      const res = await fetchGtxString(item, sourceLang, targetLang, fetchFn, timeoutMs, signal);
      if (!detectedLang && res.detectedLang) {
        detectedLang = res.detectedLang;
      }
      return res.translated;
    },
  );

  return { translations, detectedLang };
}

async function translateBatchInternal(
  texts: string[],
  cache: Map<string, CacheEntry>,
  maxCacheEntries: number,
  defaults: {
    sourceLang: string;
    targetLang: string;
    timeoutMs: number;
    fetchFn: typeof fetch;
    aiTranslateFn?: AiTranslateFn;
  },
  options?: TranslateOptions,
): Promise<TranslationItemResult[]> {
  if (texts.length === 0) {
    return [];
  }

  const sourceLang = normalizeLang(options?.sourceLang, defaults.sourceLang);
  const targetLang = normalizeLang(options?.targetLang, defaults.targetLang);
  const fetchFn = options?.fetchFn ?? defaults.fetchFn;
  const timeoutMs = options?.timeoutMs ?? defaults.timeoutMs;
  const aiTranslateFn = options?.aiTranslateFn ?? defaults.aiTranslateFn;
  const useAiFallback = options?.useAiFallback ?? true;
  const signal = options?.signal;

  const resolved = new Map<string, CacheEntry>();
  const pendingUnique: string[] = [];
  const pendingSeen = new Set<string>();

  for (const raw of texts) {
    if (shouldSkipTranslation(raw)) {
      continue;
    }
    const trimmed = raw.trim();
    if (sourceLang !== 'auto' && sourceLang === targetLang) {
      continue;
    }
    const key = makeCacheKey(sourceLang, targetLang, trimmed);
    const hit = cache.get(key);
    if (hit) {
      // Refresh LRU ordering.
      cache.delete(key);
      cache.set(key, hit);
      resolved.set(trimmed, hit);
      continue;
    }
    if (!pendingSeen.has(trimmed)) {
      pendingSeen.add(trimmed);
      pendingUnique.push(trimmed);
    }
  }

  const chunks = chunkTexts(pendingUnique, DEFAULT_MAX_CHUNK_CHARS, DEFAULT_MAX_CHUNK_ITEMS);
  for (const chunk of chunks) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('Translation aborted');
    }

    try {
      const result = await translateChunkWithGtx(chunk, sourceLang, targetLang, fetchFn, timeoutMs, signal);
      for (let i = 0; i < chunk.length; i += 1) {
        const entry: CacheEntry = {
          translated: result.translations[i] ?? chunk[i],
          detectedLang: result.detectedLang,
          provider: 'gtx',
        };
        resolved.set(chunk[i], entry);
        setBoundedCache(cache, makeCacheKey(sourceLang, targetLang, chunk[i]), entry, maxCacheEntries);
      }
    } catch (gtxError) {
      if (useAiFallback && aiTranslateFn) {
        const aiResults = await aiTranslateFn(chunk, sourceLang, targetLang, signal);
        if (aiResults.length !== chunk.length) {
          throw new Error(
            `AI translation fallback returned ${aiResults.length} item(s), expected ${chunk.length}`,
          );
        }
        for (let i = 0; i < chunk.length; i += 1) {
          const entry: CacheEntry = {
            translated: aiResults[i] ?? chunk[i],
            provider: 'ai',
          };
          resolved.set(chunk[i], entry);
          setBoundedCache(cache, makeCacheKey(sourceLang, targetLang, chunk[i]), entry, maxCacheEntries);
        }
      } else {
        throw gtxError;
      }
    }
  }

  return texts.map((original) => {
    if (shouldSkipTranslation(original) || (sourceLang !== 'auto' && sourceLang === targetLang)) {
      return {
        original,
        translated: original,
        cached: false,
        provider: 'passthrough',
      };
    }

    const trimmed = original.trim();
    const entry = resolved.get(trimmed);
    const wasCached = !pendingSeen.has(trimmed) && entry !== undefined;
    if (!entry) {
      return {
        original,
        translated: original,
        cached: false,
        provider: 'passthrough',
      };
    }

    return {
      original,
      translated: preserveEdgeWhitespace(original, entry.translated),
      detectedLang: entry.detectedLang,
      cached: wasCached,
      provider: entry.provider,
    };
  });
}

export function createTextTranslator(options: TextTranslatorOptions = {}): TextTranslator {
  const cache = new Map<string, CacheEntry>();
  const maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const defaultSourceLang = normalizeLang(options.defaultSourceLang, 'auto');
  const defaultTargetLang = normalizeLang(options.defaultTargetLang, 'ru');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const aiTranslateFn = options.aiTranslateFn;

  const translateBatch = (
    texts: string[],
    callOptions?: TranslateOptions,
  ): Promise<TranslationItemResult[]> =>
    translateBatchInternal(
      texts,
      cache,
      maxCacheEntries,
      {
        sourceLang: defaultSourceLang,
        targetLang: defaultTargetLang,
        timeoutMs,
        fetchFn,
        aiTranslateFn,
      },
      callOptions,
    );

  const translateText = async (
    text: string,
    callOptions?: TranslateOptions,
  ): Promise<TextTranslationResult> => {
    const sourceLang = normalizeLang(callOptions?.sourceLang, defaultSourceLang);
    const targetLang = normalizeLang(callOptions?.targetLang, defaultTargetLang);
    const [item] = await translateBatch([text], callOptions);
    return {
      text: item ? item.translated : text,
      detectedLang: item?.detectedLang,
      sourceLang,
      targetLang,
      cached: item?.cached ?? false,
      provider: item?.provider ?? 'passthrough',
    };
  };

  return {
    translateText,
    translateBatch,
    clearCache: (): void => {
      cache.clear();
    },
    getCacheSize: (): number => cache.size,
  };
}

export function clearTextTranslationCache(): void {
  sharedCache.clear();
}

export async function translateBatch(
  texts: string[],
  options?: TranslateOptions,
): Promise<TranslationItemResult[]> {
  return translateBatchInternal(
    texts,
    sharedCache,
    DEFAULT_MAX_CACHE_ENTRIES,
    {
      sourceLang: 'auto',
      targetLang: 'ru',
      timeoutMs: DEFAULT_TIMEOUT_MS,
      fetchFn: globalThis.fetch,
    },
    options,
  );
}

export async function translateText(
  text: string,
  options?: TranslateOptions,
): Promise<TextTranslationResult> {
  const sourceLang = normalizeLang(options?.sourceLang, 'auto');
  const targetLang = normalizeLang(options?.targetLang, 'ru');
  const [item] = await translateBatch([text], options);
  return {
    text: item ? item.translated : text,
    detectedLang: item?.detectedLang,
    sourceLang,
    targetLang,
    cached: item?.cached ?? false,
    provider: item?.provider ?? 'passthrough',
  };
}
