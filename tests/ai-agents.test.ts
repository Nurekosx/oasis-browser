import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ModuleManager } from '../src/main/module-manager.ts';
import type { ModuleHostBridge } from '../src/main/module-manager.ts';
import { SecretStore } from '../src/main/secret-store.ts';
import type { SecretCipher } from '../src/main/secret-store.ts';
import {
  AI_EXTRA_IPC,
  AI_PROVIDER_PRESETS,
  analyzeImageWithAi,
  callChatCompletions,
  callClaudeMessages,
  callResponsesApi,
  createAiAgentsModule,
  DomAgentController,
  editImage,
  generateImage,
  listModels,
  parseAgentActionJson,
  parseSseChunk,
  streamChatCompletions,
} from '../src/modules/ai-agents/index.ts';
import type { ITabController, IWindowController } from '../src/shared/host-contracts.ts';
import { OASIS_IPC } from '../src/shared/ipc-channels.ts';
import type { Disposable } from '../src/shared/module-contract.ts';
import type { TabState } from '../src/shared/types.ts';

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function headersToRecord(input: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  const h = new Headers(input);
  h.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

function createFakeCipher(): SecretCipher {
  const prefix = Buffer.from('ENC_TEST:', 'utf8');
  return {
    isEncryptionAvailable(): boolean {
      return true;
    },
    encryptString(plainText: string): Buffer {
      const payload = Buffer.from(plainText, 'utf8').map((b) => b ^ 0x5a);
      return Buffer.concat([prefix, payload]);
    },
    decryptString(encrypted: Buffer): string {
      const body = encrypted.subarray(prefix.length).map((b) => b ^ 0x5a);
      return Buffer.from(body).toString('utf8');
    },
  };
}

function createFakeTabs(opts?: {
  onExecute?: (js: string) => unknown;
  onNavigate?: (url: string) => void;
}): {
  tabs: ITabController;
  executedScripts: string[];
  navigatedUrls: string[];
  createdTabs: string[];
} {
  const executedScripts: string[] = [];
  const navigatedUrls: string[] = [];
  const createdTabs: string[] = [];
  const sampleTab: TabState = {
    id: 'tab-1',
    title: 'Тестовая страница',
    url: 'https://example.com',
    pinned: false,
    active: true,
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };

  const tabs: ITabController = {
    getActiveTab: () => sampleTab,
    getAllTabs: () => [sampleTab],
    createTab: (url = 'about:blank') => {
      createdTabs.push(url);
      return { ...sampleTab, id: `tab-${createdTabs.length + 1}`, url };
    },
    closeTab: () => {},
    activateTab: () => {},
    togglePinTab: () => {},
    navigateActive: (url: string) => {
      navigatedUrls.push(url);
      opts?.onNavigate?.(url);
    },
    goBack: () => {},
    goForward: () => {},
    reload: () => {},
    stop: () => {},
    async executeInActiveTab<T = unknown>(js: string): Promise<T> {
      executedScripts.push(js);
      if (opts?.onExecute) {
        return opts.onExecute(js) as T;
      }
      return { ok: true, tag: 'button' } as T;
    },
    insertCssInActiveTab: async () => {},
    removeCssFromActiveTab: async () => {},
    broadcastToTabs: () => {},
    onTabLoaded: (): Disposable => ({ dispose: () => {} }),
    suspendBackgroundTabs: () => 0,
    resumeSuspendedTabs: () => 0,
    setActiveTabBackgroundThrottling: () => {},
    getSession: () => null,
  };

  return { tabs, executedScripts, navigatedUrls, createdTabs };
}

function createFakeWindow(): { window: IWindowController; sidebarStates: Array<{ open: boolean; panel?: string }> } {
  const sidebarStates: Array<{ open: boolean; panel?: string }> = [];
  const window: IWindowController = {
    setTopChromeHidden: () => {},
    setFullscreen: () => {},
    setSidebarState: (open: boolean, activePanel?: string) => {
      sidebarStates.push({ open, panel: activePanel });
    },
    setUiOverlayOpen: () => {},
    setCloseTabShortcutLocked: () => {},
    onWindowMinimizeOrBlur: (): Disposable => ({ dispose: () => {} }),
  };
  return { window, sidebarStates };
}

function createFakeHost(): {
  bridge: ModuleHostBridge;
  handlers: Map<string, (...args: any[]) => any>;
  settings: Map<string, unknown>;
  notifications: Array<{ event: string; payload: unknown }>;
} {
  const handlers = new Map<string, (...args: any[]) => any>();
  const settings = new Map<string, unknown>();
  const notifications: Array<{ event: string; payload: unknown }> = [];

  const bridge: ModuleHostBridge = {
    registerIpcHandle(channel: string, handler: (...args: any[]) => any): Disposable {
      handlers.set(channel, handler);
      return {
        dispose(): void {
          handlers.delete(channel);
        },
      };
    },
    notifyUi(event: string, payload: unknown): void {
      notifications.push({ event, payload });
    },
    getUserDataPath: () => os.tmpdir(),
    getSetting: <T>(key: string, fallback: T): T =>
      settings.has(key) ? (settings.get(key) as T) : fallback,
    setSetting: <T>(key: string, value: T): void => {
      settings.set(key, value);
    },
  };

  return { bridge, handlers, settings, notifications };
}

describe('AI Providers (Tooken Club all 6 endpoints + presets)', () => {
  it('defines Tooken Club as primary preset and includes LM Studio, Ollama, OpenAI, Gemini, DeepSeek', () => {
    const byId = new Map(AI_PROVIDER_PRESETS.map((p) => [p.id, p]));
    assert.equal(AI_PROVIDER_PRESETS[0].id, 'tooken-club');
    assert.equal(byId.get('tooken-club')?.baseUrl, 'https://tooken.club/v1');
    assert.equal(byId.get('lm-studio')?.baseUrl, 'http://127.0.0.1:1234/v1');
    assert.equal(byId.get('ollama')?.baseUrl, 'http://127.0.0.1:11434/v1');
    assert.equal(byId.get('openai')?.baseUrl, 'https://api.openai.com/v1');
    assert.equal(
      byId.get('gemini')?.baseUrl,
      'https://generativelanguage.googleapis.com/v1beta/openai',
    );
    assert.equal(byId.get('deepseek')?.baseUrl, 'https://api.deepseek.com/v1');
    assert.ok(byId.has('custom'));
  });

  it('routes all 6 Tooken Club endpoints accurately with expected headers and payloads', async () => {
    const calls: CapturedCall[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const headers = headersToRecord(init?.headers);
      calls.push({ url, method, headers, body: init?.body });

      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini', owned_by: 'openai' }, { id: 'claude-3-7-sonnet' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/chat/completions')) {
        return new Response(JSON.stringify({ model: 'gpt-4o-mini', choices: [{ message: { content: 'Привет из чата' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/responses')) {
        return new Response(JSON.stringify({ id: 'resp_1', model: 'gpt-4o-mini', output_text: 'Ответ Responses API' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/messages')) {
        return new Response(JSON.stringify({ model: 'claude-3-7-sonnet', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ответ Claude' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/images/generations')) {
        return new Response(JSON.stringify({ data: [{ url: 'https://tooken.club/img/gen.png' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/images/edits')) {
        return new Response(JSON.stringify({ data: [{ b64_json: 'ZmFrZQ==' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const apiKey = 'sk-tooken-secret-123';

    // 1. GET /models
    const models = await listModels({ providerId: 'tooken-club', apiKey, fetchImpl: fakeFetch });
    assert.deepEqual(models.map((m) => m.id), ['gpt-4o-mini', 'claude-3-7-sonnet']);

    // 2. POST /chat/completions
    const chat = await callChatCompletions({
      providerId: 'tooken-club',
      apiKey,
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Привет' }],
      fetchImpl: fakeFetch,
    });
    assert.equal(chat.content, 'Привет из чата');

    // 3. POST /responses
    const resp = await callResponsesApi({
      providerId: 'tooken-club',
      apiKey,
      model: 'gpt-4o-mini',
      input: 'Тест',
      fetchImpl: fakeFetch,
    });
    assert.equal(resp.content, 'Ответ Responses API');

    // 4. POST /messages (Claude compatibility headers)
    const msg = await callClaudeMessages({
      providerId: 'tooken-club',
      apiKey,
      model: 'claude-3-7-sonnet',
      messages: [{ role: 'user', content: 'Скажи привет' }],
      fetchImpl: fakeFetch,
    });
    assert.equal(msg.content, 'Ответ Claude');

    // 5. POST /images/generations
    const gen = await generateImage({
      providerId: 'tooken-club',
      apiKey,
      prompt: 'Спокойный сад',
      fetchImpl: fakeFetch,
    });
    assert.equal(gen.images[0]?.url, 'https://tooken.club/img/gen.png');

    // 6a. POST /images/edits (multipart FormData)
    const editMp = await editImage({
      providerId: 'tooken-club',
      apiKey,
      prompt: 'Добавь рассвет',
      imageBase64: Buffer.from('pngdata').toString('base64'),
      mimeType: 'image/png',
      transport: 'multipart',
      fetchImpl: fakeFetch,
    });
    assert.equal(editMp.images[0]?.b64Json, 'ZmFrZQ==');

    // 6b. POST /images/edits (JSON base64)
    const editJson = await editImage({
      providerId: 'tooken-club',
      apiKey,
      prompt: 'Добавь закат',
      imageBase64: Buffer.from('pngdata').toString('base64'),
      transport: 'json',
      fetchImpl: fakeFetch,
    });
    assert.equal(editJson.images[0]?.b64Json, 'ZmFrZQ==');

    assert.equal(calls.length, 7);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].url, 'https://tooken.club/v1/models');
    assert.equal(calls[0].headers.authorization, `Bearer ${apiKey}`);

    assert.equal(calls[1].method, 'POST');
    assert.equal(calls[1].url, 'https://tooken.club/v1/chat/completions');

    assert.equal(calls[2].method, 'POST');
    assert.equal(calls[2].url, 'https://tooken.club/v1/responses');

    assert.equal(calls[3].method, 'POST');
    assert.equal(calls[3].url, 'https://tooken.club/v1/messages');
    assert.equal(calls[3].headers['anthropic-version'], '2023-06-01');
    assert.equal(calls[3].headers['x-api-key'], apiKey);
    assert.equal(calls[3].headers.authorization, `Bearer ${apiKey}`);

    assert.equal(calls[4].method, 'POST');
    assert.equal(calls[4].url, 'https://tooken.club/v1/images/generations');

    assert.equal(calls[5].method, 'POST');
    assert.equal(calls[5].url, 'https://tooken.club/v1/images/edits');
    assert.ok(calls[5].body instanceof FormData, 'Expected multipart FormData body');

    assert.equal(calls[6].method, 'POST');
    assert.equal(calls[6].url, 'https://tooken.club/v1/images/edits');
    assert.equal(calls[6].headers['content-type'], 'application/json');
  });

  it('supports Vision OCR helper analyzeImageWithAi for translator integration', async () => {
    const captured: { body: Record<string, unknown> | null } = { body: null };
    const fakeFetch: typeof fetch = async (_input, init) => {
      captured.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ model: 'gpt-4o-mini', choices: [{ message: { content: 'Переведённый текст' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await analyzeImageWithAi({
      providerId: 'tooken-club',
      apiKey: 'sk-vision',
      imageBase64: 'YWJj',
      mimeType: 'image/jpeg',
      fetchImpl: fakeFetch,
    });

    assert.equal(res.text, 'Переведённый текст');
    assert.ok(captured.body);
    const msgs = captured.body.messages as Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>;
    assert.equal(msgs[0].content[1].type, 'image_url');
    assert.equal(msgs[0].content[1].image_url?.url, 'data:image/jpeg;base64,YWJj');
  });
});

describe('SSE Parsing (chat/completions streaming)', () => {
  it('parses fragmented SSE chunks, CRLF lines, and [DONE]', () => {
    const part1 = parseSseChunk('data: {"choices":[{"delta":{"content":"При"}}]}\r\ndata: {"choi');
    assert.deepEqual(part1.deltas, ['При']);
    assert.equal(part1.done, false);

    const part2 = parseSseChunk('ces":[{"delta":{"content":"вет, мир!"}}]}\n\ndata: [DONE]\n', part1.remainder);
    assert.deepEqual(part2.deltas, ['вет, мир!']);
    assert.equal(part2.done, true);
    assert.equal(part2.remainder, '');
  });

  it('streams deltas end-to-end via streamChatCompletions', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"model":"gpt-4o-mini","choices":[{"delta":{"content":"Оа"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"зис"}}]}\n',
      'data: [DONE]\n\n',
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    const fakeFetch: typeof fetch = async () =>
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });

    const deltas: string[] = [];
    const result = await streamChatCompletions({
      providerId: 'tooken-club',
      apiKey: 'sk-stream',
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Назови браузер' }],
      fetchImpl: fakeFetch,
      onDelta: (d) => deltas.push(d),
    });

    assert.deepEqual(deltas, ['Оа', 'зис']);
    assert.equal(result.content, 'Оазис');
    assert.equal(result.done, true);
  });
});

describe('SecretStore DPAPI integration + ModuleManager lifecycle', () => {
  it('encrypts AI keys via SecretStore, never writes plaintext, and cleans up IPC/overlays on deactivate', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-ai-test-'));
    try {
      const secrets = new SecretStore(tmpDir, createFakeCipher());
      const { tabs, executedScripts, createdTabs } = createFakeTabs();
      const { window: win } = createFakeWindow();
      const host = createFakeHost();

      let capturedAuthHeader = '';
      const fakeFetch: typeof fetch = async (_input, init) => {
        capturedAuthHeader = headersToRecord(init?.headers).authorization ?? '';
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const mod = createAiAgentsModule({ tabs, window: win, secrets, fetchImpl: fakeFetch });
      const manager = new ModuleManager(host.bridge);
      manager.register(mod);

      await manager.activateModule('ai-agents');

      // Ensure all standard invoke + extra IPC handlers are registered (skip push events)
      const aiPushEvents = new Set<string>([OASIS_IPC.ai.streamChunk, OASIS_IPC.ai.agentState]);
      for (const ch of Object.values(OASIS_IPC.ai)) {
        if (aiPushEvents.has(ch)) continue;
        assert.equal(host.handlers.has(ch), true, `Missing IPC handler: ${ch}`);
      }
      assert.equal(host.handlers.has(AI_EXTRA_IPC.getConfig), true);
      assert.equal(host.handlers.has(AI_EXTRA_IPC.setConfig), true);
      assert.equal(host.handlers.has(AI_EXTRA_IPC.generateImage), true);
      assert.equal(host.handlers.has(AI_EXTRA_IPC.editImage), true);
      assert.equal(host.handlers.has(AI_EXTRA_IPC.extractSelection), true);
      assert.equal(host.handlers.has(AI_EXTRA_IPC.openWebChat), true);

      // Save key securely via IPC
      const plainKey = 'sk-super-secret-dpapi-check';
      const saveRes = (await host.handlers.get(OASIS_IPC.ai.saveKey)?.({
        providerId: 'tooken-club',
        apiKey: plainKey,
      })) as { hasKey: boolean };
      assert.equal(saveRes.hasKey, true);
      assert.equal(await host.handlers.get(OASIS_IPC.ai.hasKey)?.('tooken-club'), true);

      // Verify secrets.enc on disk does NOT contain plaintext
      const encRaw = fs.readFileSync(path.join(tmpDir, 'secrets.enc'), 'utf8');
      assert.equal(encRaw.includes(plainKey), false, 'Plaintext API key must never be stored');

      // Verify ai:set-config strips any accidentally passed apiKey
      await host.handlers.get(AI_EXTRA_IPC.setConfig)?.({
        providerId: 'tooken-club',
        model: 'gpt-4o-mini',
        apiKey: 'SHOULD_NOT_BE_SAVED',
      });
      const storedSettings = JSON.stringify(Array.from(host.settings.entries()));
      assert.equal(storedSettings.includes('SHOULD_NOT_BE_SAVED'), false);

      // Verify listModels reads decrypted key from SecretStore
      await host.handlers.get(OASIS_IPC.ai.listModels)?.('tooken-club');
      assert.equal(capturedAuthHeader, `Bearer ${plainKey}`);

      // Open web chat preset without API key
      await host.handlers.get(AI_EXTRA_IPC.openWebChat)?.('alice');
      assert.deepEqual(createdTabs, ['https://alice.yandex.ru']);

      // Deactivate unregisters all IPC channels and removes overlays
      await manager.deactivateModule('ai-agents');
      for (const ch of Object.values(OASIS_IPC.ai)) {
        assert.equal(host.handlers.has(ch), false, `IPC handler leaked after deactivate: ${ch}`);
      }
      assert.ok(
        executedScripts.some((js) => js.includes('data-oasis-overlay="ai-agent"')),
        'Expected deactivate() to clear ai-agent DOM overlays',
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('DOM Agent Hard Confirmation Gate', () => {
  it('blocks click/type/navigate until explicit confirmPendingAction("execute"), skips cleanly, and runs at most once', async () => {
    const { tabs, executedScripts, navigatedUrls } = createFakeTabs();
    const agent = new DomAgentController({ tabs });

    const countActionCalls = (kind: string): number =>
      executedScripts.filter((js) => js.includes(`/* oasis-agent-action:${kind} */`)).length;

    // 1. CLICK gate: before confirm -> 0 executions, after skip -> 0 executions
    const clickProposal1 = agent.proposeAction(
      { type: 'click', index: 3, reason: 'Открыть меню' },
      'Открыть настройки',
    );
    assert.ok(clickProposal1);
    assert.equal(agent.getState().phase, 'awaiting-confirmation');
    assert.equal(countActionCalls('click'), 0);

    const skipped = await agent.confirmPendingAction('skip', clickProposal1.id);
    assert.equal(skipped.executed, false);
    assert.equal(countActionCalls('click'), 0);

    // 2. CLICK gate: after execute -> EXACTLY 1 execution, even if confirmed twice
    const clickProposal2 = agent.proposeAction({ type: 'click', index: 3, reason: 'Открыть меню' });
    assert.ok(clickProposal2);
    assert.equal(countActionCalls('click'), 0);

    const exec1 = await agent.confirmPendingAction('execute', clickProposal2.id);
    const exec2 = await agent.confirmPendingAction('execute', clickProposal2.id);
    assert.equal(exec1.executed, true);
    assert.equal(exec2.executed, false);
    assert.equal(countActionCalls('click'), 1);

    // 3. TYPE gate: never runs before confirm, rejected on skip, runs once on execute
    const typeProposal = agent.proposeAction({
      type: 'type',
      index: 2,
      text: 'Оазис',
      submit: true,
      reason: 'Ввести запрос',
    });
    assert.ok(typeProposal);
    assert.equal(countActionCalls('type'), 0);

    await agent.confirmPendingAction('skip');
    assert.equal(countActionCalls('type'), 0);

    agent.proposeAction({
      type: 'type',
      index: 2,
      text: 'Оазис',
      submit: false,
      reason: 'Ввести запрос ещё раз',
    });
    assert.equal(countActionCalls('type'), 0);
    const typeExec = await agent.confirmPendingAction('execute');
    assert.equal(typeExec.executed, true);
    assert.equal(countActionCalls('type'), 1);

    // 4. NAVIGATE gate + unsafe protocol rejection
    assert.throws(() => parseAgentActionJson('{"type":"navigate","url":"javascript:alert(1)"}'));
    const navProposal = agent.proposeAction({
      type: 'navigate',
      url: 'https://ya.ru',
      reason: 'Перейти на Яндекс',
    });
    assert.ok(navProposal);
    assert.equal(navigatedUrls.length, 0);

    const navExec = await agent.confirmPendingAction('execute');
    assert.equal(navExec.executed, true);
    assert.deepEqual(navigatedUrls, ['https://ya.ru/']);
  });
});
