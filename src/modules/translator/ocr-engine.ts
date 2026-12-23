import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { RecognizeResult, Worker } from 'tesseract.js';
import type { TranslationItemResult } from './text-engine.ts';

export const MAX_OCR_IMAGE_BYTES = 15 * 1024 * 1024;
const DEFAULT_IMAGE_TIMEOUT_MS = 15_000;
const MIN_OCR_CONFIDENCE = 25;

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrTranslatedBlock {
  text: string;
  translatedText: string;
  confidence: number;
  box: NormalizedBox;
}

export type OcrEngineMode = 'tesseract' | 'vision';

export interface VisionTranslateInput {
  imageDataUrl: string;
  mimeType: string;
  sourceLang: string;
  targetLang: string;
  signal?: AbortSignal;
}

export interface VisionTranslateOutput {
  fullText: string;
  blocks: OcrTranslatedBlock[];
}

export type VisionTranslateFn = (input: VisionTranslateInput) => Promise<VisionTranslateOutput>;

export interface OcrRequest {
  imageUrl?: string;
  dataUrl?: string;
  engine?: OcrEngineMode;
  langs?: string;
  sourceLang?: string;
  targetLang?: string;
  signal?: AbortSignal;
}

export interface OcrTranslateResult {
  engine: OcrEngineMode;
  imageWidth: number;
  imageHeight: number;
  fullText: string;
  translatedFullText: string;
  blocks: OcrTranslatedBlock[];
  imageUrl?: string;
}

export interface MinimalTesseractWorker {
  recognize(
    image: Buffer | string,
    options?: Record<string, unknown>,
    output?: Record<string, boolean>,
  ): Promise<RecognizeResult>;
  terminate(): Promise<unknown>;
}

export type OcrWorkerFactory = (
  langs: string,
  langPath: string,
) => Promise<MinimalTesseractWorker>;

export interface OcrEngineDeps {
  translateBatchFn: (
    texts: string[],
    options?: { sourceLang?: string; targetLang?: string; signal?: AbortSignal },
  ) => Promise<TranslationItemResult[]>;
  visionTranslateFn?: VisionTranslateFn;
  fetchFn?: typeof fetch;
  workerFactory?: OcrWorkerFactory;
  langCacheDir?: string;
}

export interface OcrEngine {
  recognizeAndTranslate(request: OcrRequest): Promise<OcrTranslateResult>;
  isWorkerLoaded(): boolean;
  dispose(): Promise<void>;
}

const requireFromHere = createRequire(import.meta.url);

const ALLOWED_IMAGE_MIME = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/bmp',
  'image/gif',
  'image/tiff',
]);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function normalizeBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  imageWidth: number,
  imageHeight: number,
): NormalizedBox {
  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  const x = clamp01(x0 / safeW);
  const y = clamp01(y0 / safeH);
  const right = clamp01(x1 / safeW);
  const bottom = clamp01(y1 / safeH);
  return {
    x,
    y,
    width: Math.max(0.01, right - x),
    height: Math.max(0.01, bottom - y),
  };
}

/**
 * Pure binary header parser for common raster formats (PNG, GIF, BMP, JPEG, WebP).
 * Returns null if format cannot be determined without decoding pixels.
 */
export function readImageDimensions(
  buffer: Buffer,
): { width: number; height: number } | null {
  if (buffer.length < 10) {
    return null;
  }

  // PNG: 8-byte signature + IHDR chunk (width @ 16, height @ 20)
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }

  // GIF87a / GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    const width = buffer.readUInt16LE(6);
    const height = buffer.readUInt16LE(8);
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }

  // BMP
  if (buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    const width = Math.abs(buffer.readInt32LE(18));
    const height = Math.abs(buffer.readInt32LE(22));
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }

  // WebP
  if (
    buffer.length >= 30 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunkType = buffer.toString('ascii', 12, 16);
    if (chunkType === 'VP8X' && buffer.length >= 30) {
      const width = 1 + buffer.readUIntLE(24, 3);
      const height = 1 + buffer.readUIntLE(27, 3);
      if (width > 0 && height > 0) {
        return { width, height };
      }
    } else if (chunkType === 'VP8L' && buffer.length >= 25) {
      const b0 = buffer[21];
      const b1 = buffer[22];
      const b2 = buffer[23];
      const b3 = buffer[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0) {
        return { width, height };
      }
    } else if (chunkType === 'VP8 ' && buffer.length >= 30) {
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) {
        return { width, height };
      }
    }
  }

  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (offset + 2 > buffer.length) {
        break;
      }
      const segmentLength = buffer.readUInt16BE(offset);
      if (segmentLength < 2 || offset + segmentLength > buffer.length) {
        break;
      }
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;
      if (isSof && segmentLength >= 7) {
        const height = buffer.readUInt16BE(offset + 3);
        const width = buffer.readUInt16BE(offset + 5);
        if (width > 0 && height > 0) {
          return { width, height };
        }
        break;
      }
      offset += segmentLength;
    }
  }

  return null;
}

function parseDataUrl(dataUrl: string): { buffer: Buffer; mimeType: string; dataUrl: string } {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Некорректный data URL изображения');
  }
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIME.has(rawMime)) {
    throw new Error(`Неподдерживаемый формат изображения: ${mimeType}`);
  }
  const b64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((b64.length * 3) / 4);
  if (estimatedBytes > MAX_OCR_IMAGE_BYTES) {
    throw new Error(`Изображение превышает лимит ${Math.round(MAX_OCR_IMAGE_BYTES / 1024 / 1024)} МБ`);
  }
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Пустое изображение');
  }
  if (buffer.length > MAX_OCR_IMAGE_BYTES) {
    throw new Error(`Изображение превышает лимит ${Math.round(MAX_OCR_IMAGE_BYTES / 1024 / 1024)} МБ`);
  }
  return { buffer, mimeType, dataUrl: `data:${mimeType};base64,${b64}` };
}

function sniffImageMime(buffer: Buffer, fallback = 'image/png'): string {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 4 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return 'image/gif';
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp';
  }
  return fallback;
}

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`Изображение превышает лимит ${Math.round(maxBytes / 1024 / 1024)} МБ`);
    }
  }

  if (!response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new Error(`Изображение превышает лимит ${Math.round(maxBytes / 1024 / 1024)} МБ`);
    }
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Изображение превышает лимит ${Math.round(maxBytes / 1024 / 1024)} МБ`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

async function downloadImageInMain(
  rawUrl: string,
  fetchFn: typeof fetch,
  externalSignal?: AbortSignal,
): Promise<{ buffer: Buffer; mimeType: string; dataUrl: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Некорректный URL изображения');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Недопустимый протокол изображения: ${parsed.protocol}`);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error('Таймаут загрузки изображения'));
  }, DEFAULT_IMAGE_TIMEOUT_MS);

  const onAbort = (): void => {
    controller.abort(externalSignal?.reason ?? new Error('Загрузка изображения отменена'));
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      onAbort();
    } else {
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }
  }

  try {
    const response = await fetchFn(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Не удалось загрузить изображение (HTTP ${response.status})`);
    }
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (contentType && !contentType.startsWith('image/') && contentType !== 'application/octet-stream') {
      throw new Error(`Ожидалось изображение, получен тип: ${contentType}`);
    }

    const buffer = await readResponseWithLimit(response, MAX_OCR_IMAGE_BYTES);
    if (buffer.length === 0) {
      throw new Error('Загружено пустое изображение');
    }
    const mimeType = contentType.startsWith('image/')
      ? (contentType === 'image/jpg' ? 'image/jpeg' : contentType)
      : sniffImageMime(buffer);
    return {
      buffer,
      mimeType,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
    };
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onAbort);
    }
  }
}

function findTrainedDataFile(lang: string): string | null {
  try {
    const pkgJsonPath = requireFromHere.resolve(`@tesseract.js-data/${lang}/package.json`);
    const pkgDir = path.dirname(pkgJsonPath);
    const candidates = [
      path.join(pkgDir, '4.0.0_best_int', `${lang}.traineddata.gz`),
      path.join(pkgDir, '4.0.0', `${lang}.traineddata.gz`),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolves a local directory containing all requested `<lang>.traineddata.gz` files
 * from installed `@tesseract.js-data/*` packages so OCR runs fully offline.
 */
export function resolveLocalTessdataDir(langs: string, cacheDir?: string): string {
  const langList = Array.from(
    new Set(
      langs
        .split('+')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0),
    ),
  );
  if (langList.length === 0) {
    throw new Error('Не указаны языки OCR');
  }

  const resolvedFiles: Array<{ lang: string; filePath: string }> = [];
  for (const lang of langList) {
    const found = findTrainedDataFile(lang);
    if (!found) {
      throw new Error(`Локальные данные OCR для языка "${lang}" (@tesseract.js-data/${lang}) не найдены`);
    }
    resolvedFiles.push({ lang, filePath: found });
  }

  // Single language can be loaded straight from its npm package directory.
  if (resolvedFiles.length === 1) {
    return path.dirname(resolvedFiles[0].filePath);
  }

  const targetDir = cacheDir ?? path.join(os.tmpdir(), 'oasis-tesseract-lang');
  fs.mkdirSync(targetDir, { recursive: true });

  for (const { lang, filePath } of resolvedFiles) {
    const dest = path.join(targetDir, `${lang}.traineddata.gz`);
    let needsCopy = true;
    if (fs.existsSync(dest)) {
      const srcStat = fs.statSync(filePath);
      const dstStat = fs.statSync(dest);
      needsCopy = srcStat.size !== dstStat.size;
    }
    if (needsCopy) {
      fs.copyFileSync(filePath, dest);
    }
  }

  return targetDir;
}

async function defaultCreateWorker(
  langs: string,
  langPath: string,
): Promise<MinimalTesseractWorker> {
  const mod = await import('tesseract.js');
  const tesseract = (mod.default ?? mod) as {
    createWorker: (
      langs?: string,
      oem?: number,
      options?: Record<string, unknown>,
    ) => Promise<Worker>;
    OEM: { LSTM_ONLY: number };
  };
  const worker = await tesseract.createWorker(langs, tesseract.OEM.LSTM_ONLY, {
    langPath,
    cacheMethod: 'none',
    gzip: true,
    errorHandler: () => {
      // Errors reject the corresponding promise in tesseract.js without crashing Main.
    },
  });
  return {
    recognize: (image, options, output) =>
      worker.recognize(
        image,
        options as Parameters<Worker['recognize']>[1],
        output as Parameters<Worker['recognize']>[2],
      ),
    terminate: () => worker.terminate(),
  };
}

interface RawOcrBlock {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function extractRawBlocks(result: RecognizeResult): RawOcrBlock[] {
  const blocks: RawOcrBlock[] = [];
  const data = result.data;

  if (Array.isArray(data.blocks)) {
    for (const block of data.blocks) {
      if (Array.isArray(block.paragraphs) && block.paragraphs.length > 0) {
        for (const para of block.paragraphs) {
          const text = (para.text ?? '').replace(/\s+/g, ' ').trim();
          if (!text || para.confidence < MIN_OCR_CONFIDENCE) {
            continue;
          }
          blocks.push({
            text,
            confidence: para.confidence,
            x0: para.bbox.x0,
            y0: para.bbox.y0,
            x1: para.bbox.x1,
            y1: para.bbox.y1,
          });
        }
      } else {
        const text = (block.text ?? '').replace(/\s+/g, ' ').trim();
        if (!text || block.confidence < MIN_OCR_CONFIDENCE) {
          continue;
        }
        blocks.push({
          text,
          confidence: block.confidence,
          x0: block.bbox.x0,
          y0: block.bbox.y0,
          x1: block.bbox.x1,
          y1: block.bbox.y1,
        });
      }
    }
  }

  if (blocks.length === 0) {
    const fallbackText = (data.text ?? '').replace(/\s+/g, ' ').trim();
    if (fallbackText) {
      blocks.push({
        text: fallbackText,
        confidence: typeof data.confidence === 'number' ? data.confidence : 0,
        x0: 0,
        y0: 0,
        x1: 1,
        y1: 1,
      });
    }
  }

  return blocks;
}

export function createOcrEngine(deps: OcrEngineDeps): OcrEngine {
  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  const workerFactory = deps.workerFactory ?? defaultCreateWorker;

  let activeWorker: MinimalTesseractWorker | null = null;
  let activeLangs: string | null = null;
  let workerInitPromise: Promise<MinimalTesseractWorker> | null = null;
  let generation = 0;

  const terminateCurrentWorker = async (): Promise<void> => {
    generation += 1;
    const workerToClose = activeWorker;
    activeWorker = null;
    activeLangs = null;
    workerInitPromise = null;
    if (workerToClose) {
      await workerToClose.terminate();
    }
  };

  const ensureWorker = async (langs: string): Promise<MinimalTesseractWorker> => {
    if (activeWorker && activeLangs === langs) {
      return activeWorker;
    }
    if (workerInitPromise && activeLangs === langs) {
      return workerInitPromise;
    }
    if (activeWorker || workerInitPromise) {
      await terminateCurrentWorker();
    }

    const myGen = generation;
    activeLangs = langs;
    const initPromise = (async (): Promise<MinimalTesseractWorker> => {
      const langPath = deps.workerFactory
        ? (deps.langCacheDir ?? '')
        : resolveLocalTessdataDir(langs, deps.langCacheDir);
      const worker = await workerFactory(langs, langPath);
      if (myGen !== generation) {
        // Engine was disposed or reinitialized while worker was starting.
        await worker.terminate();
        throw new Error('OCR worker was terminated during initialization');
      }
      activeWorker = worker;
      workerInitPromise = null;
      return worker;
    })();

    workerInitPromise = initPromise;
    try {
      return await initPromise;
    } catch (err) {
      if (myGen === generation) {
        workerInitPromise = null;
        activeLangs = null;
      }
      throw err;
    }
  };

  const recognizeAndTranslate = async (request: OcrRequest): Promise<OcrTranslateResult> => {
    const engine: OcrEngineMode = request.engine ?? 'tesseract';
    const sourceLang = request.sourceLang ?? 'auto';
    const targetLang = request.targetLang ?? 'ru';

    if (!request.dataUrl && !request.imageUrl) {
      throw new Error('Не указан imageUrl или dataUrl для OCR');
    }

    const imageInput = request.dataUrl
      ? parseDataUrl(request.dataUrl)
      : await downloadImageInMain(request.imageUrl as string, fetchFn, request.signal);

    const dims = readImageDimensions(imageInput.buffer);

    if (engine === 'vision') {
      if (!deps.visionTranslateFn) {
        throw new Error(
          'Vision OCR не подключён: выберите провайдер ИИ (например Tooken Club) или локальный Tesseract.',
        );
      }
      const visionResult = await deps.visionTranslateFn({
        imageDataUrl: imageInput.dataUrl,
        mimeType: imageInput.mimeType,
        sourceLang,
        targetLang,
        signal: request.signal,
      });
      const blocks = visionResult.blocks.map((block) => ({
        ...block,
        box: {
          x: clamp01(block.box.x),
          y: clamp01(block.box.y),
          width: Math.max(0.01, Math.min(1, block.box.width)),
          height: Math.max(0.01, Math.min(1, block.box.height)),
        },
      }));
      return {
        engine: 'vision',
        imageWidth: dims?.width ?? 0,
        imageHeight: dims?.height ?? 0,
        fullText: visionResult.fullText,
        translatedFullText: blocks.map((b) => b.translatedText).join('\n').trim(),
        blocks,
        imageUrl: request.imageUrl,
      };
    }

    const langs = (request.langs ?? 'eng+rus').trim() || 'eng+rus';
    const worker = await ensureWorker(langs);
    const recognition = await worker.recognize(
      imageInput.buffer,
      {},
      { text: true, blocks: true },
    );
    const rawBlocks = extractRawBlocks(recognition);

    const fallbackW = Math.max(1, ...rawBlocks.map((b) => b.x1));
    const fallbackH = Math.max(1, ...rawBlocks.map((b) => b.y1));
    const imageWidth = dims?.width ?? fallbackW;
    const imageHeight = dims?.height ?? fallbackH;

    const translations = rawBlocks.length > 0
      ? await deps.translateBatchFn(
          rawBlocks.map((b) => b.text),
          { sourceLang, targetLang, signal: request.signal },
        )
      : [];

    const blocks: OcrTranslatedBlock[] = rawBlocks.map((raw, idx) => ({
      text: raw.text,
      translatedText: translations[idx]?.translated ?? raw.text,
      confidence: raw.confidence,
      box: raw.x1 === 1 && raw.y1 === 1 && rawBlocks.length === 1 && raw.x0 === 0 && raw.y0 === 0
        ? { x: 0.04, y: 0.04, width: 0.92, height: 0.92 }
        : normalizeBox(raw.x0, raw.y0, raw.x1, raw.y1, imageWidth, imageHeight),
    }));

    return {
      engine: 'tesseract',
      imageWidth: dims?.width ?? 0,
      imageHeight: dims?.height ?? 0,
      fullText: (recognition.data.text ?? '').trim(),
      translatedFullText: blocks.map((b) => b.translatedText).join('\n').trim(),
      blocks,
      imageUrl: request.imageUrl,
    };
  };

  return {
    recognizeAndTranslate,
    isWorkerLoaded: (): boolean => activeWorker !== null,
    dispose: terminateCurrentWorker,
  };
}
