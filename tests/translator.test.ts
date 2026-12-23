import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { VideoTranslationStatus } from '@vot.js/core/types/providers/yandex';
import { createTranslatorModule } from '../src/modules/translator/index.ts';
import type { MinimalTesseractWorker } from '../src/modules/translator/ocr-engine.ts';
import {
  buildPageTranslateScript,
  buildTranslatorCleanupScript,
  buildTranslatorMountScript,
} from '../src/modules/translator/page-script.ts';
import {
  chunkTexts,
  createTextTranslator,
  preserveEdgeWhitespace,
} from '../src/modules/translator/text-engine.ts';
import {
  extractVideoId,
  isSupportedVideoUrl,
  normalizeVotResponse,
} from '../src/modules/translator/vot-video.ts';
import type { ITabController } from '../src/shared/host-contracts.ts';
import { OASIS_IPC } from '../src/shared/ipc-channels.ts';
import type { Disposable, OasisModuleContext } from '../src/shared/module-contract.ts';
import type { TabState } from '../src/shared/types.ts';

function makeGtxResponse(translated: string, detectedLang = 'en'): Response {
  return new Response(JSON.stringify([[[translated, 'src', null, null, 10]], null, detectedLang]), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createFakeTabs(initialUrl = 'https://example.com/article') {
  const executedScripts: string[] = [];
  const broadcasts: Array<{ channel: string; payload: unknown }> = [];
  const loadListeners = new Set<(tabId: string, url: string) => void>();
  let unsubscribedCount = 0;

  const activeTab: TabState = {
    id: 'tab-1',
    title: 'Test',
    url: initialUrl,
    pinned: false,
    active: true,
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };

  const controller: ITabController = {
    getActiveTab: () => activeTab,
    getAllTabs: () => [activeTab],
    createTab: () => activeTab,
    closeTab: () => {},
    activateTab: () => {},
    togglePinTab: () => {},
    navigateActive: () => {},
    goBack: () => {},
    goForward: () => {},
    reload: () => {},
    stop: () => {},
    executeInActiveTab: async <T = unknown>(js: string): Promise<T> => {
      executedScripts.push(js);
      if (js.includes('collectTextNodes')) {
        return [{ id: 1, text: 'Hello' }] as T;
      }
      return { count: 1, reverted: true, cleaned: true } as T;
    },
    insertCssInActiveTab: async () => {},
    removeCssFromActiveTab: async () => {},
    broadcastToTabs: (channel: string, payload?: unknown) => {
      broadcasts.push({ channel, payload });
    },
    onTabLoaded: (cb: (tabId: string, url: string) => void): Disposable => {
      loadListeners.add(cb);
      return {
        dispose: () => {
          if (loadListeners.delete(cb)) {
            unsubscribedCount += 1;
          }
        },
      };
    },
    suspendBackgroundTabs: () => 0,
    resumeSuspendedTabs: () => 0,
    setActiveTabBackgroundThrottling: () => {},
    getSession: () => null,
  };

  return {
    controller,
    executedScripts,
    broadcasts,
    triggerTabLoaded: (tabId: string, url: string) => {
      for (const cb of loadListeners) {
        cb(tabId, url);
      }
    },
    getListenerCount: () => loadListeners.size,
    getUnsubscribedCount: () => unsubscribedCount,
  };
}

function createFakeContext() {
  const ipcHandlers = new Map<string, (...args: any[]) => any>();
  const disposables: Disposable[] = [];
  const notifications: Array<{ event: string; payload: unknown }> = [];
  const settings = new Map<string, unknown>();

  const ctx: OasisModuleContext = {
    registerDisposable: (d) => {
      disposables.push(d);
    },
    registerIpcHandle: (channel, handler) => {
      ipcHandlers.set(channel, handler);
    },
    registerTimer: () => {},
    getTabManager: () => null,
    getWindowManager: () => null,
    getUserDataPath: () => 'C:\\Temp\\OasisTest',
    notifyUi: (event, payload) => {
      notifications.push({ event, payload });
    },
    getSetting: <T>(key: string, fallback: T): T =>
      settings.has(key) ? (settings.get(key) as T) : fallback,
    setSetting: <T>(key: string, value: T): void => {
      settings.set(key, value);
    },
  };

  return { ctx, ipcHandlers, disposables, notifications };
}

describe('translator text-engine', () => {
  it('chunkTexts splits batches by maxChars and maxItems while preserving order', () => {
    assert.deepEqual(chunkTexts([]), []);
    assert.deepEqual(
      chunkTexts(['one', 'two', 'three', 'four', 'five'], 1000, 2),
      [['one', 'two'], ['three', 'four'], ['five']],
    );

    // With separator overhead (17 chars), 50 + 17 + 50 > 60 and 30 + 17 + 10 <= 60.
    const longChunks = chunkTexts(['a'.repeat(50), 'b'.repeat(30), 'c'.repeat(10)], 60, 10);
    assert.equal(longChunks.length, 2);
    assert.deepEqual(longChunks[0], ['a'.repeat(50)]);
    assert.deepEqual(longChunks[1], ['b'.repeat(30), 'c'.repeat(10)]);

    const oversized = chunkTexts(['x'.repeat(200), 'small'], 40, 10);
    assert.equal(oversized.length, 2);
    assert.equal(oversized[0][0].length, 200);
    assert.equal(oversized[1][0], 'small');
  });

  it('preserveEdgeWhitespace keeps leading/trailing whitespace intact', () => {
    assert.equal(preserveEdgeWhitespace('  Hello  \n', 'Привет'), '  Привет  \n');
    assert.equal(preserveEdgeWhitespace('\tWorld', ' Мир '), '\tМир');
    assert.equal(preserveEdgeWhitespace('   \n  ', 'ignored'), '   \n  ');
    assert.equal(preserveEdgeWhitespace('Hi', '  Привет  '), 'Привет');
  });

  it('translateBatch translates with mock fetch, caches repeated calls, and skips non-lexical items', async () => {
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async (input) => {
      fetchCalls += 1;
      const url = new URL(String(input));
      const q = url.searchParams.get('q') ?? '';
      const mapped = q
        .replace('Hello', 'Привет')
        .replace('World', 'Мир');
      return makeGtxResponse(mapped, 'en');
    };

    const translator = createTextTranslator({ fetchFn: mockFetch });
    const first = await translator.translateBatch(['  Hello ', '12345', '   ', 'World', 'Hello']);
    assert.equal(fetchCalls, 1);
    assert.equal(first[0].translated, '  Привет ');
    assert.equal(first[1].translated, '12345');
    assert.equal(first[1].provider, 'passthrough');
    assert.equal(first[2].translated, '   ');
    assert.equal(first[3].translated, 'Мир');
    assert.equal(first[4].translated, 'Привет');
    assert.equal(translator.getCacheSize(), 2);

    const second = await translator.translateBatch(['Hello', 'World']);
    assert.equal(fetchCalls, 1, 'Expected cached results without extra HTTP requests');
    assert.equal(second[0].cached, true);
    assert.equal(second[1].cached, true);
    assert.equal(second[0].translated, 'Привет');
  });

  it('falls back to per-item translation if batch delimiter is altered and uses AI fallback on failure', async () => {
    let calls = 0;
    const brokenBatchFetch: typeof fetch = async (input) => {
      calls += 1;
      const q = new URL(String(input)).searchParams.get('q') ?? '';
      if (q.includes('OASIS_0')) {
        return makeGtxResponse('broken delimiter response', 'en');
      }
      return makeGtxResponse(q === 'Alpha' ? 'Альфа' : 'Бета', 'en');
    };

    const translator = createTextTranslator({ fetchFn: brokenBatchFetch });
    const res = await translator.translateBatch(['Alpha', 'Beta']);
    assert.equal(calls, 3);
    assert.equal(res[0].translated, 'Альфа');
    assert.equal(res[1].translated, 'Бета');

    const failingFetch: typeof fetch = async () => new Response('fail', { status: 503 });
    const aiTranslator = createTextTranslator({
      fetchFn: failingFetch,
      aiTranslateFn: async (texts) => texts.map((t) => `AI:${t}`),
    });
    const aiRes = await aiTranslator.translateBatch(['Gamma']);
    assert.equal(aiRes[0].translated, 'AI:Gamma');
    assert.equal(aiRes[0].provider, 'ai');
  });
});

describe('translator vot-video helpers', () => {
  it('isSupportedVideoUrl detects supported video platforms and rejects unrelated URLs', () => {
    assert.equal(isSupportedVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
    assert.equal(isSupportedVideoUrl('https://youtu.be/dQw4w9WgXcQ'), true);
    assert.equal(isSupportedVideoUrl('https://vimeo.com/123456789'), true);
    assert.equal(isSupportedVideoUrl('https://example.com/page'), false);
    assert.equal(isSupportedVideoUrl('not-a-valid-url'), false);
    assert.equal(isSupportedVideoUrl('http://localhost:3000/video.mp4'), false);
  });

  it('extractVideoId extracts IDs cleanly across supported video services', () => {
    assert.equal(extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12'), 'dQw4w9WgXcQ');
    assert.equal(extractVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractVideoId('https://www.youtube.com/shorts/AbCdEfGhIjK'), 'AbCdEfGhIjK');
    assert.equal(extractVideoId('https://vimeo.com/987654321'), '987654321');
    assert.equal(extractVideoId('https://rutube.ru/video/0123456789abcdef0123456789abcdef/'), '0123456789abcdef0123456789abcdef');
    assert.equal(extractVideoId('https://example.com/watch'), null);
  });

  it('normalizeVotResponse maps raw @vot.js statuses to normalized states', () => {
    const ready = normalizeVotResponse(
      {
        translationId: 'tr-1',
        translated: true,
        url: 'https://cdn.example/audio.mp3',
        remainingTime: 0,
        status: VideoTranslationStatus.FINISHED,
      },
      { videoUrl: 'https://youtu.be/dQw4w9WgXcQ', videoId: 'dQw4w9WgXcQ' },
    );
    assert.equal(ready.status, 'ready');
    assert.equal(ready.audioUrl, 'https://cdn.example/audio.mp3');

    const waiting = normalizeVotResponse({
      translationId: 'tr-2',
      translated: false,
      remainingTime: 15,
      status: VideoTranslationStatus.WAITING,
    });
    assert.equal(waiting.status, 'waiting');
    assert.equal(waiting.remainingTimeSec, 15);

    const sessionReq = normalizeVotResponse({
      translationId: 'tr-3',
      translated: false,
      remainingTime: 0,
      status: VideoTranslationStatus.SESSION_REQUIRED,
    });
    assert.equal(sessionReq.status, 'session_required');

    const failed = normalizeVotResponse({
      translationId: 'tr-4',
      translated: false,
      remainingTime: 0,
      status: VideoTranslationStatus.FAILED,
      message: 'broken',
    });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.message, 'broken');
  });
});

describe('translator page-script generators', () => {
  it('generates Shadow DOM mount/cleanup scripts and escapes script tags safely', () => {
    const mount = buildTranslatorMountScript({ targetLang: 'ru' });
    assert.ok(mount.includes('attachShadow'));
    assert.ok(mount.includes('data-oasis-overlay'));
    assert.ok(mount.includes('Озвучка (VOT)'));

    const cleanup = buildTranslatorCleanupScript();
    assert.ok(cleanup.includes('[data-oasis-overlay="translator"]'));
    assert.ok(cleanup.includes('dispose'));

    const translate = buildPageTranslateScript([{ id: 1, text: '</script><img onerror=1>' }]);
    assert.ok(!translate.includes('</script>'));
    assert.ok(translate.includes('\\u003c/script>'));
  });
});

describe('createTranslatorModule lifecycle', () => {
  it('mounts on tab load, initializes OCR lazily, polls VOT, and cleans everything on deactivate', async () => {
    const tabs = createFakeTabs('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const fakeCtx = createFakeContext();
    let terminateCalls = 0;
    let createWorkerCalls = 0;
    let votTranslateCalls = 0;

    const fakeWorker: MinimalTesseractWorker = {
      recognize: async () => ({
        jobId: 'job-1',
        data: {
          text: 'Hello OCR',
          confidence: 92,
          oem: 'LSTM_ONLY',
          osd: '',
          psm: 'AUTO',
          version: '5',
          hocr: null,
          tsv: null,
          box: null,
          unlv: null,
          sd: null,
          imageColor: null,
          imageGrey: null,
          imageBinary: null,
          rotateRadians: null,
          pdf: null,
          debug: null,
          blocks: [
            {
              text: 'Hello OCR',
              confidence: 92,
              blocktype: 'TEXT',
              bbox: { x0: 10, y0: 20, x1: 110, y1: 60 },
              page: null as never,
              paragraphs: [
                {
                  text: 'Hello OCR',
                  confidence: 92,
                  bbox: { x0: 10, y0: 20, x1: 110, y1: 60 },
                  is_ltr: true,
                  lines: [],
                },
              ],
            },
          ],
        },
      }),
      terminate: async () => {
        terminateCalls += 1;
        return {};
      },
    };

    const mod = createTranslatorModule({
      tabs: tabs.controller,
      fetchFn: async (input) => {
        const q = new URL(String(input)).searchParams.get('q') ?? '';
        return makeGtxResponse(q.replace('Hello OCR', 'Привет OCR'), 'en');
      },
      ocrWorkerFactory: async () => {
        createWorkerCalls += 1;
        return fakeWorker;
      },
      votVideoDataResolver: async (url) => ({
        url,
        videoId: 'dQw4w9WgXcQ',
        host: 'youtube',
      }),
      votClientFactory: () => ({
        translateVideo: async () => {
          votTranslateCalls += 1;
          return {
            translationId: 'tr-wait',
            translated: false,
            remainingTime: 30,
            status: VideoTranslationStatus.WAITING,
          };
        },
        getSubtitles: async () => ({ waiting: false, subtitles: [] }),
      }),
      minPollDelayMs: 500,
      maxPollDelayMs: 500,
    });

    await mod.activate(fakeCtx.ctx);

    // All 6 translator invoke IPC handlers are registered (skip push event channel).
    for (const channel of Object.values(OASIS_IPC.translator)) {
      if (channel === OASIS_IPC.translator.videoStatus) continue;
      assert.equal(fakeCtx.ipcHandlers.has(channel), true, `Missing handler for ${channel}`);
    }
    assert.equal(tabs.getListenerCount(), 1);
    assert.equal(createWorkerCalls, 0, 'OCR worker must be created lazily');

    // Run OCR with a minimal 1x1 PNG data URL.
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const ocrHandler = fakeCtx.ipcHandlers.get(OASIS_IPC.translator.ocrImage);
    const ocrResult = await ocrHandler?.({
      dataUrl: tinyPngDataUrl,
      engine: 'tesseract',
      renderOnPage: false,
    });
    assert.equal(createWorkerCalls, 1);
    assert.equal(ocrResult.blocks[0].translatedText, 'Привет OCR');

    // Trigger VOT video translation (enters waiting state and starts poll timer).
    const toggleVideo = fakeCtx.ipcHandlers.get(OASIS_IPC.translator.toggleVideo);
    const videoStatus = await toggleVideo?.({
      action: 'start',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    assert.equal(videoStatus.videoState, 'waiting');
    const callsBeforeDeactivate = votTranslateCalls;

    // Deactivate must terminate worker, unsubscribe onTabLoaded, cancel timers, and clean overlays.
    await mod.deactivate();

    assert.equal(terminateCalls, 1, 'Tesseract worker must be terminated on deactivate');
    assert.equal(tabs.getListenerCount(), 0, 'onTabLoaded listener must be unsubscribed');
    assert.equal(tabs.getUnsubscribedCount(), 1);
    assert.ok(
      tabs.broadcasts.some(
        (b) => b.channel === 'oasis:clear-module-overlays' && b.payload === 'translator',
      ),
    );
    assert.ok(tabs.executedScripts.some((s) => s.includes('delete window.__oasisTranslator')));

    // Subsequent tab loads must NOT inject anything.
    const scriptsAfterDeactivate = tabs.executedScripts.length;
    tabs.triggerTabLoaded('tab-1', 'https://example.org/new');
    assert.equal(tabs.executedScripts.length, scriptsAfterDeactivate);

    // Wait longer than poll delay to verify background poll timer was cancelled.
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(votTranslateCalls, callsBeforeDeactivate);
  });
});
