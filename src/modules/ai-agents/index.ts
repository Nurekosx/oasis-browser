import type { SecretStore } from '../../main/secret-store.ts';
import type { ITabController, IWindowController } from '../../shared/host-contracts.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';
import {
  buildAgentPlannerPrompt,
  clearAgentOverlay,
  DomAgentController,
  extractPageContext,
  extractSelection,
  parseAgentActionJson,
} from './dom-agent.ts';
import type {
  AgentConfirmDecision,
  AgentPlanInput,
  DomAgentAction,
  DomAgentState,
} from './dom-agent.ts';
import {
  AI_PROVIDER_PRESETS,
  analyzeImageWithAi,
  callChatCompletions,
  callClaudeMessages,
  callResponsesApi,
  editImage,
  generateImage,
  getProviderApiKey,
  getProviderPreset,
  hasProviderApiKey,
  listModels,
  resolveProviderBaseUrl,
  saveProviderApiKey,
  streamChatCompletions,
  WEB_CHAT_PRESETS,
} from './providers.ts';
import type {
  AiApiMode,
  AiChatMessage,
  AiProviderId,
  AnalyzeImageOptions,
  AnalyzeImageResult,
} from './providers.ts';

export { analyzeImageWithAi } from './providers.ts';
export {
  AI_PROVIDER_PRESETS,
  WEB_CHAT_PRESETS,
  listModels,
  callChatCompletions,
  streamChatCompletions,
  callResponsesApi,
  callClaudeMessages,
  generateImage,
  editImage,
  parseSseChunk,
} from './providers.ts';
export type {
  AiProviderId,
  AiApiMode,
  AiProviderPreset,
  WebChatPreset,
  AiModelInfo,
  AiChatMessage,
  AnalyzeImageOptions,
  AnalyzeImageResult,
} from './providers.ts';
export {
  DomAgentController,
  extractPageContext,
  extractSelection,
  indexInteractiveElements,
  clearAgentOverlay,
  parseAgentActionJson,
  requiresConfirmation,
} from './dom-agent.ts';
export type {
  PageContext,
  SelectionContext,
  IndexedDomElement,
  DomAgentAction,
  AgentConfirmDecision,
  DomAgentState,
} from './dom-agent.ts';

export const AI_AGENTS_CONFIG_KEY = 'aiAgentsConfig';

export const AI_EXTRA_IPC = Object.freeze({
  getConfig: 'ai:get-config' as const,
  setConfig: 'ai:set-config' as const,
  generateImage: 'ai:generate-image' as const,
  editImage: 'ai:edit-image' as const,
  extractSelection: 'ai:extract-selection' as const,
  openWebChat: 'ai:open-web-chat' as const,
  stopChat: 'ai:stop-chat' as const,
  getPageContext: 'ai:get-page-context' as const,
  streamChunk: 'ai:stream-chunk' as const,
  agentState: 'ai:agent-state' as const,
});

export interface AiAgentsConfig {
  providerId: AiProviderId;
  customBaseUrl: string;
  model: string;
  apiMode: AiApiMode;
  imageModel: string;
  systemPrompt: string;
}

export const DEFAULT_AI_AGENTS_CONFIG: AiAgentsConfig = {
  providerId: 'tooken-club',
  customBaseUrl: '',
  model: 'gpt-4o-mini',
  apiMode: 'chat',
  imageModel: 'gpt-image-1',
  systemPrompt:
    'Ты — спокойный и лаконичный ИИ-ассистент внутри браузера «Оазис». Отвечай на русском языке, чётко и по делу.',
};

export interface AiAgentsModuleDeps {
  tabs: ITabController;
  window: IWindowController;
  secrets: SecretStore;
  fetchImpl?: typeof fetch;
}

export interface AiAgentsModule extends IOasisModule {
  analyzeImageWithAi(opts: AnalyzeImageOptions): Promise<AnalyzeImageResult>;
  getAgentController(): DomAgentController;
}

interface ChatRequestPayload {
  requestId?: string;
  messages?: AiChatMessage[];
  prompt?: string;
  model?: string;
  providerId?: AiProviderId;
  customBaseUrl?: string;
  apiMode?: AiApiMode;
  stream?: boolean;
  includePageContext?: boolean;
  temperature?: number;
  maxTokens?: number;
  systemPrompt?: string;
}

interface SaveKeyPayload {
  providerId?: AiProviderId;
  apiKey?: string;
}

interface ListModelsPayload {
  providerId?: AiProviderId;
  customBaseUrl?: string;
}

interface SummarizePayload {
  requestId?: string;
  model?: string;
  providerId?: AiProviderId;
  customBaseUrl?: string;
  stream?: boolean;
}

interface AgentConfirmPayload {
  decision: AgentConfirmDecision;
  actionId?: string;
}

function isValidProviderId(value: unknown): value is AiProviderId {
  return AI_PROVIDER_PRESETS.some((p) => p.id === value);
}

function isValidApiMode(value: unknown): value is AiApiMode {
  return value === 'chat' || value === 'responses' || value === 'messages';
}

function sanitizeConfig(raw: Partial<AiAgentsConfig> | null | undefined): AiAgentsConfig {
  const providerId = isValidProviderId(raw?.providerId)
    ? raw.providerId
    : DEFAULT_AI_AGENTS_CONFIG.providerId;
  const preset = getProviderPreset(providerId);
  return {
    providerId,
    customBaseUrl: typeof raw?.customBaseUrl === 'string' ? raw.customBaseUrl.trim() : '',
    model:
      typeof raw?.model === 'string' && raw.model.trim()
        ? raw.model.trim()
        : preset.defaultModel,
    apiMode: isValidApiMode(raw?.apiMode) ? raw.apiMode : DEFAULT_AI_AGENTS_CONFIG.apiMode,
    imageModel:
      typeof raw?.imageModel === 'string' && raw.imageModel.trim()
        ? raw.imageModel.trim()
        : (preset.defaultImageModel ?? DEFAULT_AI_AGENTS_CONFIG.imageModel),
    systemPrompt:
      typeof raw?.systemPrompt === 'string' && raw.systemPrompt.trim()
        ? raw.systemPrompt.trim()
        : DEFAULT_AI_AGENTS_CONFIG.systemPrompt,
  };
}

function extractProviderArg(arg: unknown, fallback: AiProviderId): AiProviderId {
  if (typeof arg === 'string' && isValidProviderId(arg)) {
    return arg;
  }
  if (arg && typeof arg === 'object') {
    const rec = arg as Record<string, unknown>;
    if (isValidProviderId(rec.providerId)) {
      return rec.providerId;
    }
  }
  return fallback;
}

function resolveWebChatUrl(input: unknown): string {
  if (typeof input === 'string') {
    const byId = WEB_CHAT_PRESETS.find((p) => p.id === input);
    if (byId) {
      return byId.url;
    }
    const parsed = new URL(input);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    throw new Error('Веб-чаты можно открывать только по HTTPS');
  }
  if (input && typeof input === 'object') {
    const rec = input as Record<string, unknown>;
    if (typeof rec.id === 'string') {
      const byId = WEB_CHAT_PRESETS.find((p) => p.id === rec.id);
      if (byId) {
        return byId.url;
      }
    }
    if (typeof rec.url === 'string') {
      const parsed = new URL(rec.url);
      if (parsed.protocol === 'https:') {
        return parsed.toString();
      }
    }
  }
  throw new Error('Не указан веб-чат для открытия');
}

export function createAiAgentsModule(deps: AiAgentsModuleDeps): AiAgentsModule {
  let active = false;
  let sidebarOpen = false;
  let moduleCtx: OasisModuleContext | null = null;
  let lastError: string | undefined;
  const activeControllers = new Set<AbortController>();

  const readConfig = (): AiAgentsConfig => {
    const stored = moduleCtx?.getSetting<Partial<AiAgentsConfig>>(
      AI_AGENTS_CONFIG_KEY,
      DEFAULT_AI_AGENTS_CONFIG,
    );
    return sanitizeConfig(stored);
  };

  const writeConfig = (patch: Partial<AiAgentsConfig>): AiAgentsConfig => {
    const current = readConfig();
    const merged = sanitizeConfig({
      ...current,
      ...patch,
    });
    moduleCtx?.setSetting<AiAgentsConfig>(AI_AGENTS_CONFIG_KEY, merged);
    return merged;
  };

  const buildHasKeysMap = (): Record<AiProviderId, boolean> => {
    const map = {} as Record<AiProviderId, boolean>;
    for (const preset of AI_PROVIDER_PRESETS) {
      map[preset.id] = hasProviderApiKey(deps.secrets, preset.id);
    }
    return map;
  };

  const trackController = (): AbortController => {
    const controller = new AbortController();
    activeControllers.add(controller);
    return controller;
  };

  const releaseController = (controller: AbortController): void => {
    activeControllers.delete(controller);
  };

  const abortAllRequests = (): void => {
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  };

  const notifyAgentState = (state: DomAgentState): void => {
    moduleCtx?.notifyUi(AI_EXTRA_IPC.agentState, state);
  };

  const runPlanner = async (input: AgentPlanInput): Promise<DomAgentAction> => {
    const config = readConfig();
    const apiKey = getProviderApiKey(deps.secrets, config.providerId);
    const baseUrl = resolveProviderBaseUrl(config.providerId, config.customBaseUrl);
    const prompt = buildAgentPlannerPrompt(input);

    const response = await callChatCompletions({
      providerId: config.providerId,
      baseUrl,
      apiKey,
      model: config.model,
      messages: [
        {
          role: 'system',
          content:
            'Ты — планировщик браузерного агента «Оазис». Возвращай исключительно валидный JSON с одним следующим шагом.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.1,
      maxTokens: 500,
      signal: input.signal,
      fetchImpl: deps.fetchImpl,
    });

    return parseAgentActionJson(response.content);
  };

  const agent = new DomAgentController({
    tabs: deps.tabs,
    planStep: runPlanner,
    onStateChange: notifyAgentState,
    maxSteps: 10,
  });

  const runChatRequest = async (payload: ChatRequestPayload) => {
    const config = readConfig();
    const providerId = isValidProviderId(payload.providerId)
      ? payload.providerId
      : config.providerId;
    const baseUrl = resolveProviderBaseUrl(
      providerId,
      payload.customBaseUrl ?? (providerId === config.providerId ? config.customBaseUrl : undefined),
    );
    const apiKey = getProviderApiKey(deps.secrets, providerId);
    const model = payload.model?.trim() || config.model;
    const apiMode = isValidApiMode(payload.apiMode) ? payload.apiMode : config.apiMode;
    const systemPrompt = payload.systemPrompt?.trim() || config.systemPrompt;
    const requestId = payload.requestId || `chat-${Date.now()}`;

    const messages: AiChatMessage[] = Array.isArray(payload.messages) && payload.messages.length > 0
      ? payload.messages.slice()
      : payload.prompt
        ? [{ role: 'user', content: payload.prompt }]
        : [];

    if (messages.length === 0) {
      throw new Error('Пустой запрос к ИИ-ассистенту');
    }

    let finalSystem = systemPrompt;
    if (payload.includePageContext) {
      const page = await extractPageContext(deps.tabs);
      const contextBlock = [
        `Контекст активной вкладки:`,
        `Заголовок: ${page.title}`,
        `URL: ${page.url}`,
        page.selectedText ? `Выделенный текст:\n${page.selectedText}` : '',
        page.textContent ? `Текст страницы:\n${page.textContent}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      finalSystem = `${systemPrompt}\n\n${contextBlock}`;
    }

    const controller = trackController();
    try {
      if (apiMode === 'responses') {
        const result = await callResponsesApi({
          providerId,
          baseUrl,
          apiKey,
          model,
          instructions: finalSystem,
          input: messages,
          temperature: payload.temperature,
          maxOutputTokens: payload.maxTokens,
          signal: controller.signal,
          fetchImpl: deps.fetchImpl,
        });
        if (payload.stream && result.content) {
          moduleCtx?.notifyUi(AI_EXTRA_IPC.streamChunk, {
            requestId,
            delta: result.content,
            done: true,
            model: result.model,
          });
        }
        return { requestId, content: result.content, model: result.model, apiMode };
      }

      if (apiMode === 'messages') {
        const claudeMessages = messages
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          }));
        const result = await callClaudeMessages({
          providerId,
          baseUrl,
          apiKey,
          model,
          system: finalSystem,
          messages: claudeMessages.length > 0 ? claudeMessages : [{ role: 'user', content: '' }],
          temperature: payload.temperature,
          maxTokens: payload.maxTokens ?? 2048,
          signal: controller.signal,
          fetchImpl: deps.fetchImpl,
        });
        if (payload.stream && result.content) {
          moduleCtx?.notifyUi(AI_EXTRA_IPC.streamChunk, {
            requestId,
            delta: result.content,
            done: true,
            model: result.model,
          });
        }
        return { requestId, content: result.content, model: result.model, apiMode };
      }

      const fullMessages: AiChatMessage[] = finalSystem
        ? [{ role: 'system', content: finalSystem }, ...messages.filter((m) => m.role !== 'system')]
        : messages;

      if (payload.stream) {
        const result = await streamChatCompletions({
          providerId,
          baseUrl,
          apiKey,
          model,
          messages: fullMessages,
          temperature: payload.temperature,
          maxTokens: payload.maxTokens,
          signal: controller.signal,
          fetchImpl: deps.fetchImpl,
          onDelta: (delta) => {
            moduleCtx?.notifyUi(AI_EXTRA_IPC.streamChunk, {
              requestId,
              delta,
              done: false,
            });
          },
        });
        moduleCtx?.notifyUi(AI_EXTRA_IPC.streamChunk, {
          requestId,
          delta: '',
          done: true,
          model: result.model,
        });
        return { requestId, content: result.content, model: result.model, apiMode };
      }

      const result = await callChatCompletions({
        providerId,
        baseUrl,
        apiKey,
        model,
        messages: fullMessages,
        temperature: payload.temperature,
        maxTokens: payload.maxTokens,
        signal: controller.signal,
        fetchImpl: deps.fetchImpl,
      });
      return { requestId, content: result.content, model: result.model, apiMode, usage: result.usage };
    } finally {
      releaseController(controller);
    }
  };

  const cleanup = async (): Promise<void> => {
    active = false;
    abortAllRequests();
    await agent.stop();
    await clearAgentOverlay(deps.tabs);
    moduleCtx = null;
  };

  return {
    id: 'ai-agents',
    title: 'ИИ-агенты и ассистент',
    description:
      'Tooken Club (все эндпоинты), LM Studio, Ollama, быстрые веб-чаты и пошаговый DOM-агент с подтверждением действий.',
    defaultEnabled: true,

    async activate(ctx: OasisModuleContext): Promise<void> {
      active = true;
      lastError = undefined;
      moduleCtx = ctx;

      ctx.registerDisposable({
        dispose: async (): Promise<void> => {
          await cleanup();
        },
      });

      // Standard OASIS_IPC.ai.* handlers
      ctx.registerIpcHandle(OASIS_IPC.ai.chat, async (payload: ChatRequestPayload) => {
        return runChatRequest(payload ?? {});
      });

      ctx.registerIpcHandle(OASIS_IPC.ai.listModels, async (payload?: ListModelsPayload | AiProviderId) => {
        const config = readConfig();
        const providerId = extractProviderArg(payload, config.providerId);
        const customBaseUrl =
          payload && typeof payload === 'object' ? payload.customBaseUrl : undefined;
        const baseUrl = resolveProviderBaseUrl(
          providerId,
          customBaseUrl ?? (providerId === config.providerId ? config.customBaseUrl : undefined),
        );
        const apiKey = getProviderApiKey(deps.secrets, providerId);
        const controller = trackController();
        try {
          return await listModels({
            providerId,
            baseUrl,
            apiKey,
            signal: controller.signal,
            fetchImpl: deps.fetchImpl,
          });
        } finally {
          releaseController(controller);
        }
      });

      ctx.registerIpcHandle(OASIS_IPC.ai.summarizePage, async (payload?: SummarizePayload) => {
        const page = await extractPageContext(deps.tabs);
        if (!page.textContent && !page.selectedText) {
          throw new Error('На активной вкладке нет текста для выжимки');
        }
        return runChatRequest({
          requestId: payload?.requestId,
          providerId: payload?.providerId,
          customBaseUrl: payload?.customBaseUrl,
          model: payload?.model,
          stream: payload?.stream,
          apiMode: 'chat',
          includePageContext: true,
          messages: [
            {
              role: 'user',
              content:
                'Сделай краткую, структурированную выжимку этой страницы на русском языке: главная тема, 3–6 ключевых тезисов и практический вывод.',
            },
          ],
        });
      });

      ctx.registerIpcHandle(
        OASIS_IPC.ai.saveKey,
        async (arg1: SaveKeyPayload | AiProviderId, arg2?: string) => {
          const config = readConfig();
          let providerId = config.providerId;
          let apiKey = '';
          if (typeof arg1 === 'string') {
            providerId = isValidProviderId(arg1) ? arg1 : config.providerId;
            apiKey = typeof arg2 === 'string' ? arg2 : '';
          } else if (arg1 && typeof arg1 === 'object') {
            providerId = isValidProviderId(arg1.providerId) ? arg1.providerId : config.providerId;
            apiKey = typeof arg1.apiKey === 'string' ? arg1.apiKey : '';
          }
          saveProviderApiKey(deps.secrets, providerId, apiKey);
          return {
            providerId,
            hasKey: hasProviderApiKey(deps.secrets, providerId),
          };
        },
      );

      ctx.registerIpcHandle(OASIS_IPC.ai.hasKey, async (arg?: AiProviderId | { providerId?: AiProviderId }) => {
        const config = readConfig();
        const providerId = extractProviderArg(arg, config.providerId);
        return hasProviderApiKey(deps.secrets, providerId);
      });

      ctx.registerIpcHandle(OASIS_IPC.ai.agentStart, async (arg: string | { goal?: string }) => {
        const goal = typeof arg === 'string' ? arg : (arg?.goal ?? '');
        return agent.startGoal(goal);
      });

      ctx.registerIpcHandle(
        OASIS_IPC.ai.agentConfirm,
        async (arg1: AgentConfirmPayload | AgentConfirmDecision, arg2?: string) => {
          const decision: AgentConfirmDecision =
            typeof arg1 === 'string' ? arg1 : arg1?.decision;
          const actionId =
            typeof arg1 === 'object' && arg1 !== null ? arg1.actionId : arg2;

          const result = await agent.confirmPendingAction(decision, actionId);
          if (decision === 'execute' && result.executed && active) {
            // Continue planning next step after explicit user execution; mutating steps stay gated.
            await agent.continueGoal();
            return { ...result, state: agent.getState() };
          }
          return result;
        },
      );

      ctx.registerIpcHandle(OASIS_IPC.ai.agentStop, async () => {
        abortAllRequests();
        return agent.stop();
      });

      ctx.registerIpcHandle(OASIS_IPC.ai.toggleSidebar, async (forceOpen?: boolean) => {
        sidebarOpen = typeof forceOpen === 'boolean' ? forceOpen : !sidebarOpen;
        deps.window.setSidebarState(sidebarOpen, 'ai');
        return { open: sidebarOpen };
      });

      // Additional ai:* handlers
      ctx.registerIpcHandle(AI_EXTRA_IPC.getConfig, async () => {
        return {
          config: readConfig(),
          providers: AI_PROVIDER_PRESETS,
          webChats: WEB_CHAT_PRESETS,
          hasKeys: buildHasKeysMap(),
          agentState: agent.getState(),
        };
      });

      ctx.registerIpcHandle(AI_EXTRA_IPC.setConfig, async (patch: Record<string, unknown>) => {
        const safePatch: Partial<AiAgentsConfig> = {};
        if (patch && typeof patch === 'object') {
          if (isValidProviderId(patch.providerId)) safePatch.providerId = patch.providerId;
          if (typeof patch.customBaseUrl === 'string') safePatch.customBaseUrl = patch.customBaseUrl;
          if (typeof patch.model === 'string') safePatch.model = patch.model;
          if (isValidApiMode(patch.apiMode)) safePatch.apiMode = patch.apiMode;
          if (typeof patch.imageModel === 'string') safePatch.imageModel = patch.imageModel;
          if (typeof patch.systemPrompt === 'string') safePatch.systemPrompt = patch.systemPrompt;
          // Explicitly ignore any apiKey field so secrets never land in settings.json!
        }
        return {
          config: writeConfig(safePatch),
          hasKeys: buildHasKeysMap(),
        };
      });

      ctx.registerIpcHandle(
        AI_EXTRA_IPC.generateImage,
        async (payload: {
          prompt: string;
          model?: string;
          size?: string;
          n?: number;
          quality?: string;
          responseFormat?: 'url' | 'b64_json';
          providerId?: AiProviderId;
          customBaseUrl?: string;
        }) => {
          const config = readConfig();
          const providerId = isValidProviderId(payload?.providerId)
            ? payload.providerId
            : config.providerId;
          const baseUrl = resolveProviderBaseUrl(
            providerId,
            payload?.customBaseUrl ?? (providerId === config.providerId ? config.customBaseUrl : undefined),
          );
          const apiKey = getProviderApiKey(deps.secrets, providerId);
          const controller = trackController();
          try {
            return await generateImage({
              providerId,
              baseUrl,
              apiKey,
              model: payload?.model?.trim() || config.imageModel || 'gpt-image-1',
              prompt: payload.prompt,
              size: payload.size,
              n: payload.n,
              quality: payload.quality,
              responseFormat: payload.responseFormat,
              signal: controller.signal,
              fetchImpl: deps.fetchImpl,
            });
          } finally {
            releaseController(controller);
          }
        },
      );

      ctx.registerIpcHandle(
        AI_EXTRA_IPC.editImage,
        async (payload: {
          prompt: string;
          imageBase64: string;
          mimeType?: string;
          filename?: string;
          maskBase64?: string;
          maskMimeType?: string;
          model?: string;
          size?: string;
          n?: number;
          responseFormat?: 'url' | 'b64_json';
          transport?: 'multipart' | 'json';
          providerId?: AiProviderId;
          customBaseUrl?: string;
        }) => {
          const config = readConfig();
          const providerId = isValidProviderId(payload?.providerId)
            ? payload.providerId
            : config.providerId;
          const baseUrl = resolveProviderBaseUrl(
            providerId,
            payload?.customBaseUrl ?? (providerId === config.providerId ? config.customBaseUrl : undefined),
          );
          const apiKey = getProviderApiKey(deps.secrets, providerId);
          const controller = trackController();
          try {
            return await editImage({
              providerId,
              baseUrl,
              apiKey,
              model: payload?.model?.trim() || config.imageModel || 'gpt-image-1',
              prompt: payload.prompt,
              imageBase64: payload.imageBase64,
              mimeType: payload.mimeType,
              filename: payload.filename,
              maskBase64: payload.maskBase64,
              maskMimeType: payload.maskMimeType,
              size: payload.size,
              n: payload.n,
              responseFormat: payload.responseFormat,
              transport: payload.transport,
              signal: controller.signal,
              fetchImpl: deps.fetchImpl,
            });
          } finally {
            releaseController(controller);
          }
        },
      );

      ctx.registerIpcHandle(AI_EXTRA_IPC.extractSelection, async () => {
        return extractSelection(deps.tabs);
      });

      ctx.registerIpcHandle(AI_EXTRA_IPC.getPageContext, async () => {
        return extractPageContext(deps.tabs);
      });

      ctx.registerIpcHandle(AI_EXTRA_IPC.openWebChat, async (target: unknown) => {
        const url = resolveWebChatUrl(target);
        const tab = deps.tabs.createTab(url, true);
        return { url, tabId: tab.id };
      });

      ctx.registerIpcHandle(AI_EXTRA_IPC.stopChat, async () => {
        abortAllRequests();
        return { stopped: true };
      });
    },

    async deactivate(): Promise<void> {
      await cleanup();
    },

    async analyzeImageWithAi(opts: AnalyzeImageOptions): Promise<AnalyzeImageResult> {
      const config = readConfig();
      const providerId = opts.providerId ?? config.providerId;
      const baseUrl = opts.baseUrl ?? resolveProviderBaseUrl(
        providerId,
        providerId === config.providerId ? config.customBaseUrl : undefined,
      );
      const apiKey = opts.apiKey !== undefined
        ? opts.apiKey
        : getProviderApiKey(deps.secrets, providerId);
      const controller = trackController();
      try {
        return await analyzeImageWithAi({
          ...opts,
          providerId,
          baseUrl,
          apiKey,
          model: opts.model ?? config.model,
          signal: opts.signal ?? controller.signal,
          fetchImpl: opts.fetchImpl ?? deps.fetchImpl,
        });
      } finally {
        releaseController(controller);
      }
    },

    getAgentController(): DomAgentController {
      return agent;
    },

    getStatus(): ModuleStatus {
      const config = readConfig();
      const preset = getProviderPreset(config.providerId);
      const hasKey = hasProviderApiKey(deps.secrets, config.providerId);
      const agentState = agent.getState();
      const summary = active
        ? agentState.phase === 'awaiting-confirmation'
          ? `Ждёт подтверждения: ${agentState.pendingAction?.action.type ?? 'действие'}`
          : `${preset.name} · ${config.model}${preset.requiresKey && !hasKey ? ' (нужен ключ)' : ''}`
        : 'Отключён';
      return {
        id: 'ai-agents',
        enabled: active,
        active,
        summary,
        ...(lastError ? { error: lastError } : {}),
      };
    },
  };
}
