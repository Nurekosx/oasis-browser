import type { SecretStore } from '../../main/secret-store.ts';

export type AiProviderId =
  | 'tooken-club'
  | 'lm-studio'
  | 'ollama'
  | 'openai'
  | 'gemini'
  | 'deepseek'
  | 'custom';

export type AiApiMode = 'chat' | 'responses' | 'messages';

export interface AiProviderPreset {
  id: AiProviderId;
  name: string;
  baseUrl: string;
  requiresKey: boolean;
  isLocal: boolean;
  supportsResponses: boolean;
  supportsMessages: boolean;
  supportsImages: boolean;
  defaultModel: string;
  defaultImageModel?: string;
  description: string;
}

export interface WebChatPreset {
  id: 'chatgpt' | 'deepseek' | 'claude' | 'alice';
  name: string;
  url: string;
  description: string;
}

export interface AiModelInfo {
  id: string;
  ownedBy?: string;
  created?: number;
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AiRequestBase {
  providerId?: AiProviderId;
  baseUrl?: string;
  apiKey?: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface ListModelsOptions extends AiRequestBase {}

export interface ChatCompletionsOptions extends AiRequestBase {
  model: string;
  messages: AiChatMessage[];
  temperature?: number;
  maxTokens?: number;
}

export interface StreamChatCompletionsOptions extends ChatCompletionsOptions {
  onDelta?: (delta: string) => void;
}

export interface ChatCompletionResult {
  content: string;
  model: string;
  usage?: AiUsage;
  raw?: unknown;
}

export interface StreamChatResult {
  content: string;
  model: string;
  done: boolean;
}

export interface ResponsesApiOptions extends AiRequestBase {
  model: string;
  input: string | AiChatMessage[];
  instructions?: string;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface ResponsesApiResult {
  content: string;
  model: string;
  responseId?: string;
  raw?: unknown;
}

export interface ClaudeMessagesOptions extends AiRequestBase {
  model: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  system?: string;
  maxTokens?: number;
  temperature?: number;
}

export interface ClaudeMessagesResult {
  content: string;
  model: string;
  stopReason?: string;
  raw?: unknown;
}

export interface GenerateImageOptions extends AiRequestBase {
  model?: string;
  prompt: string;
  size?: string;
  n?: number;
  quality?: string;
  responseFormat?: 'url' | 'b64_json';
}

export interface EditImageOptions extends AiRequestBase {
  model?: string;
  prompt: string;
  imageBase64: string;
  mimeType?: string;
  filename?: string;
  maskBase64?: string;
  maskMimeType?: string;
  size?: string;
  n?: number;
  responseFormat?: 'url' | 'b64_json';
  transport?: 'multipart' | 'json';
}

export interface GeneratedImageItem {
  url?: string;
  b64Json?: string;
  revisedPrompt?: string;
}

export interface ImageGenerationResult {
  images: GeneratedImageItem[];
  raw?: unknown;
}

export interface AnalyzeImageOptions extends AiRequestBase {
  model?: string;
  imageBase64: string;
  mimeType?: string;
  prompt?: string;
  maxTokens?: number;
}

export interface AnalyzeImageResult {
  text: string;
  model: string;
  raw?: unknown;
}

export interface SseParseResult {
  deltas: string[];
  done: boolean;
  remainder: string;
  rawEvents: Array<Record<string, unknown> | '[DONE]'>;
}

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = Object.freeze([
  {
    id: 'tooken-club',
    name: 'Tooken Club',
    baseUrl: 'https://tooken.club/v1',
    requiresKey: true,
    isLocal: false,
    supportsResponses: true,
    supportsMessages: true,
    supportsImages: true,
    defaultModel: 'gpt-4o-mini',
    defaultImageModel: 'gpt-image-1',
    description: 'Главный провайдер: models, chat/completions, responses, messages и images.',
  },
  {
    id: 'lm-studio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    requiresKey: false,
    isLocal: true,
    supportsResponses: false,
    supportsMessages: false,
    supportsImages: false,
    defaultModel: 'local-model',
    description: 'Локальный сервер LM Studio на вашем ПК (без API-ключа).',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    requiresKey: false,
    isLocal: true,
    supportsResponses: false,
    supportsMessages: false,
    supportsImages: false,
    defaultModel: 'llama3.2',
    description: 'Локальная Ollama через OpenAI-совместимый API (без API-ключа).',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
    isLocal: false,
    supportsResponses: true,
    supportsMessages: false,
    supportsImages: true,
    defaultModel: 'gpt-4o-mini',
    defaultImageModel: 'gpt-image-1',
    description: 'Официальный API OpenAI.',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresKey: true,
    isLocal: false,
    supportsResponses: false,
    supportsMessages: false,
    supportsImages: false,
    defaultModel: 'gemini-2.5-flash',
    description: 'Google Gemini через OpenAI-совместимый эндпоинт.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresKey: true,
    isLocal: false,
    supportsResponses: false,
    supportsMessages: false,
    supportsImages: false,
    defaultModel: 'deepseek-chat',
    description: 'API DeepSeek (deepseek-chat, deepseek-reasoner).',
  },
  {
    id: 'custom',
    name: 'Свой URL',
    baseUrl: '',
    requiresKey: false,
    isLocal: false,
    supportsResponses: true,
    supportsMessages: true,
    supportsImages: true,
    defaultModel: 'gpt-4o-mini',
    defaultImageModel: 'gpt-image-1',
    description: 'Произвольный OpenAI-совместимый endpoint (/v1).',
  },
]);

export const WEB_CHAT_PRESETS: readonly WebChatPreset[] = Object.freeze([
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    url: 'https://chatgpt.com',
    description: 'Веб-интерфейс OpenAI без API-ключа.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    url: 'https://chat.deepseek.com',
    description: 'Быстрый веб-чат DeepSeek.',
  },
  {
    id: 'claude',
    name: 'Claude',
    url: 'https://claude.ai',
    description: 'Веб-чат Anthropic Claude.',
  },
  {
    id: 'alice',
    name: 'Алиса',
    url: 'https://alice.yandex.ru',
    description: 'Русскоязычный ассистент Яндекса.',
  },
]);

export function getProviderPreset(providerId: AiProviderId): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find((preset) => preset.id === providerId) ?? AI_PROVIDER_PRESETS[0];
}

export function getAiSecretName(providerId: AiProviderId): string {
  return `ai:${providerId}`;
}

export function saveProviderApiKey(
  secrets: SecretStore,
  providerId: AiProviderId,
  apiKey: string,
): void {
  const trimmed = apiKey.trim();
  const secretName = getAiSecretName(providerId);
  if (!trimmed) {
    secrets.deleteSecret(secretName);
    return;
  }
  secrets.setSecret(secretName, trimmed);
}

export function hasProviderApiKey(secrets: SecretStore, providerId: AiProviderId): boolean {
  return secrets.hasSecret(getAiSecretName(providerId));
}

export function getProviderApiKey(secrets: SecretStore, providerId: AiProviderId): string | null {
  return secrets.getSecret(getAiSecretName(providerId));
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Не указан Base URL ИИ-провайдера');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Некорректный Base URL провайдера: ${trimmed}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Неподдерживаемый протокол Base URL: ${parsed.protocol}`);
  }
  return trimmed;
}

export function resolveProviderBaseUrl(providerId: AiProviderId, customBaseUrl?: string): string {
  if (providerId === 'custom') {
    return normalizeBaseUrl(customBaseUrl ?? '');
  }
  if (customBaseUrl && customBaseUrl.trim().length > 0) {
    return normalizeBaseUrl(customBaseUrl);
  }
  return normalizeBaseUrl(getProviderPreset(providerId).baseUrl);
}

function getEffectiveFetch(fetchImpl?: typeof fetch): typeof fetch {
  return fetchImpl ?? globalThis.fetch;
}

function buildAuthHeaders(apiKey?: string | null, includeAnthropic = false): Record<string, string> {
  const headers: Record<string, string> = {};
  const cleanKey = apiKey?.trim();
  if (cleanKey) {
    headers.Authorization = `Bearer ${cleanKey}`;
    if (includeAnthropic) {
      headers['x-api-key'] = cleanKey;
    }
  }
  if (includeAnthropic) {
    headers['anthropic-version'] = '2023-06-01';
  }
  return headers;
}

function sanitizeErrorText(text: string, apiKey?: string | null): string {
  let clean = text.trim();
  if (apiKey && apiKey.trim().length > 3) {
    clean = clean.split(apiKey.trim()).join('[REDACTED]');
  }
  if (clean.length > 600) {
    clean = `${clean.slice(0, 600)}…`;
  }
  return clean;
}

async function readHttpError(response: Response, apiKey?: string | null): Promise<Error> {
  let message = `HTTP ${response.status} ${response.statusText}`.trim();
  try {
    const rawText = await response.text();
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText) as {
          error?: string | { message?: string };
          message?: string;
        };
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          message = `${message}: ${parsed.error.trim()}`;
        } else if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
          message = `${message}: ${parsed.error.message}`;
        } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
          message = `${message}: ${parsed.message.trim()}`;
        } else {
          message = `${message}: ${rawText}`;
        }
      } catch {
        message = `${message}: ${rawText}`;
      }
    }
  } catch {
    // Keep HTTP status message only.
  }
  return new Error(sanitizeErrorText(message, apiKey));
}

function stripDataUrlPrefix(input: string, fallbackMime = 'image/png'): {
  base64: string;
  mimeType: string;
} {
  const trimmed = input.trim();
  const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(trimmed);
  if (match) {
    return {
      mimeType: match[1] || fallbackMime,
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: fallbackMime,
    base64: trimmed.replace(/\s+/g, ''),
  };
}

function extractUsage(raw: unknown): AiUsage | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const rec = raw as Record<string, unknown>;
  const usage = rec.usage;
  if (!usage || typeof usage !== 'object') {
    return undefined;
  }
  const u = usage as Record<string, unknown>;
  const result: AiUsage = {};
  if (typeof u.prompt_tokens === 'number') {
    result.promptTokens = u.prompt_tokens;
  } else if (typeof u.input_tokens === 'number') {
    result.promptTokens = u.input_tokens;
  }
  if (typeof u.completion_tokens === 'number') {
    result.completionTokens = u.completion_tokens;
  } else if (typeof u.output_tokens === 'number') {
    result.completionTokens = u.output_tokens;
  }
  if (typeof u.total_tokens === 'number') {
    result.totalTokens = u.total_tokens;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function extractTextFromChoiceContent(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (typeof part === 'string') {
        parts.push(part);
      } else if (part && typeof part === 'object') {
        const p = part as Record<string, unknown>;
        if (typeof p.text === 'string') {
          parts.push(p.text);
        }
      }
    }
    return parts.join('');
  }
  return '';
}

function extractDeltaFromEvent(event: Record<string, unknown>): string {
  // OpenAI / Tooken Club Chat Completions SSE format
  const choices = event.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as Record<string, unknown>;
    const delta = first.delta as Record<string, unknown> | undefined;
    if (delta) {
      const content = extractTextFromChoiceContent(delta.content);
      if (content) {
        return content;
      }
    }
    const message = first.message as Record<string, unknown> | undefined;
    if (message) {
      const content = extractTextFromChoiceContent(message.content);
      if (content) {
        return content;
      }
    }
  }

  // Responses API SSE format
  if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
    return event.delta;
  }

  // Claude Messages API SSE format
  if (event.type === 'content_block_delta' && event.delta && typeof event.delta === 'object') {
    const delta = event.delta as Record<string, unknown>;
    if (delta.type === 'text_delta' && typeof delta.text === 'string') {
      return delta.text;
    }
  }

  return '';
}

export function parseSseChunk(chunk: string, carry = ''): SseParseResult {
  const combined = carry + chunk;
  const lines = combined.split(/\r?\n/);
  const remainder = lines.pop() ?? '';

  const deltas: string[] = [];
  const rawEvents: Array<Record<string, unknown> | '[DONE]'> = [];
  let done = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) {
      continue;
    }
    if (!line.startsWith('data:')) {
      continue;
    }
    const payload = line.slice(5).trim();
    if (!payload) {
      continue;
    }
    if (payload === '[DONE]') {
      done = true;
      rawEvents.push('[DONE]');
      continue;
    }
    try {
      const parsed = JSON.parse(payload) as Record<string, unknown>;
      rawEvents.push(parsed);
      const delta = extractDeltaFromEvent(parsed);
      if (delta) {
        deltas.push(delta);
      }
    } catch {
      // Ignore malformed/keep-alive JSON lines safely.
    }
  }

  return { deltas, done, remainder, rawEvents };
}

export async function listModels(opts: ListModelsOptions): Promise<AiModelInfo[]> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);

  const response = await fetcher(`${baseUrl}/models`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...buildAuthHeaders(opts.apiKey),
    },
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const data = (await response.json()) as unknown;
  let items: unknown[] = [];
  if (Array.isArray(data)) {
    items = data;
  } else if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    if (Array.isArray(rec.data)) {
      items = rec.data;
    } else if (Array.isArray(rec.models)) {
      items = rec.models;
    }
  }

  const models: AiModelInfo[] = [];
  const seen = new Set<string>();
  for (const entry of items) {
    if (typeof entry === 'string' && entry.trim()) {
      const id = entry.trim();
      if (!seen.has(id)) {
        seen.add(id);
        models.push({ id });
      }
      continue;
    }
    if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      const id = typeof rec.id === 'string' ? rec.id.trim() : typeof rec.name === 'string' ? rec.name.trim() : '';
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const info: AiModelInfo = { id };
      if (typeof rec.owned_by === 'string') {
        info.ownedBy = rec.owned_by;
      }
      if (typeof rec.created === 'number') {
        info.created = rec.created;
      }
      models.push(info);
    }
  }

  return models;
}

export async function callChatCompletions(
  opts: ChatCompletionsOptions,
): Promise<ChatCompletionResult> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);

  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: false,
  };
  if (typeof opts.temperature === 'number') {
    body.temperature = opts.temperature;
  }
  if (typeof opts.maxTokens === 'number') {
    body.max_tokens = opts.maxTokens;
  }

  const response = await fetcher(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildAuthHeaders(opts.apiKey),
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const raw = (await response.json()) as Record<string, unknown>;
  const choices = Array.isArray(raw.choices) ? raw.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  const content = extractTextFromChoiceContent(message?.content);

  return {
    content,
    model: typeof raw.model === 'string' ? raw.model : opts.model,
    usage: extractUsage(raw),
    raw,
  };
}

export async function streamChatCompletions(
  opts: StreamChatCompletionsOptions,
): Promise<StreamChatResult> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);

  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
  };
  if (typeof opts.temperature === 'number') {
    body.temperature = opts.temperature;
  }
  if (typeof opts.maxTokens === 'number') {
    body.max_tokens = opts.maxTokens;
  }

  const response = await fetcher(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      ...buildAuthHeaders(opts.apiKey),
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json') || !response.body) {
    const raw = (await response.json()) as Record<string, unknown>;
    const choices = Array.isArray(raw.choices) ? raw.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const content = extractTextFromChoiceContent(message?.content);
    if (content) {
      opts.onDelta?.(content);
    }
    return {
      content,
      model: typeof raw.model === 'string' ? raw.model : opts.model,
      done: true,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let carry = '';
  let content = '';
  let done = false;
  let model = opts.model;

  try {
    while (true) {
      const { value, done: streamEnded } = await reader.read();
      if (streamEnded) {
        break;
      }
      const text = decoder.decode(value, { stream: true });
      const parsed = parseSseChunk(text, carry);
      carry = parsed.remainder;

      for (const evt of parsed.rawEvents) {
        if (evt !== '[DONE]' && typeof evt.model === 'string' && evt.model) {
          model = evt.model;
        }
      }
      for (const delta of parsed.deltas) {
        content += delta;
        opts.onDelta?.(delta);
      }
      if (parsed.done) {
        done = true;
        break;
      }
    }

    const tail = carry + decoder.decode();
    if (tail.trim()) {
      const parsed = parseSseChunk(`${tail}\n`, '');
      for (const delta of parsed.deltas) {
        content += delta;
        opts.onDelta?.(delta);
      }
      if (parsed.done) {
        done = true;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released lock.
    }
  }

  return { content, model, done: done || content.length > 0 };
}

export async function callResponsesApi(
  opts: ResponsesApiOptions,
): Promise<ResponsesApiResult> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);

  const body: Record<string, unknown> = {
    model: opts.model,
    input: opts.input,
    stream: false,
  };
  if (opts.instructions) {
    body.instructions = opts.instructions;
  }
  if (typeof opts.temperature === 'number') {
    body.temperature = opts.temperature;
  }
  if (typeof opts.maxOutputTokens === 'number') {
    body.max_output_tokens = opts.maxOutputTokens;
  }

  const response = await fetcher(`${baseUrl}/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildAuthHeaders(opts.apiKey),
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const raw = (await response.json()) as Record<string, unknown>;
  let content = '';
  if (typeof raw.output_text === 'string') {
    content = raw.output_text;
  } else if (Array.isArray(raw.output)) {
    const chunks: string[] = [];
    for (const item of raw.output) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const itemRec = item as Record<string, unknown>;
      if (Array.isArray(itemRec.content)) {
        for (const block of itemRec.content) {
          if (block && typeof block === 'object') {
            const b = block as Record<string, unknown>;
            if (typeof b.text === 'string') {
              chunks.push(b.text);
            }
          }
        }
      }
    }
    content = chunks.join('');
  }

  return {
    content,
    model: typeof raw.model === 'string' ? raw.model : opts.model,
    responseId: typeof raw.id === 'string' ? raw.id : undefined,
    raw,
  };
}

export async function callClaudeMessages(
  opts: ClaudeMessagesOptions,
): Promise<ClaudeMessagesResult> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 2048,
    messages: opts.messages,
    stream: false,
  };
  if (opts.system) {
    body.system = opts.system;
  }
  if (typeof opts.temperature === 'number') {
    body.temperature = opts.temperature;
  }

  const response = await fetcher(`${baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildAuthHeaders(opts.apiKey, true),
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const raw = (await response.json()) as Record<string, unknown>;
  let content = '';
  if (Array.isArray(raw.content)) {
    const parts: string[] = [];
    for (const block of raw.content) {
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        if (typeof b.text === 'string') {
          parts.push(b.text);
        }
      }
    }
    content = parts.join('');
  } else if (typeof raw.content === 'string') {
    content = raw.content;
  }

  return {
    content,
    model: typeof raw.model === 'string' ? raw.model : opts.model,
    stopReason: typeof raw.stop_reason === 'string' ? raw.stop_reason : undefined,
    raw,
  };
}

function parseImagesResponse(raw: Record<string, unknown>): ImageGenerationResult {
  const data = Array.isArray(raw.data) ? raw.data : [];
  const images: GeneratedImageItem[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    const parsed: GeneratedImageItem = {};
    if (typeof rec.url === 'string') {
      parsed.url = rec.url;
    }
    if (typeof rec.b64_json === 'string') {
      parsed.b64Json = rec.b64_json;
    }
    if (typeof rec.revised_prompt === 'string') {
      parsed.revisedPrompt = rec.revised_prompt;
    }
    if (parsed.url || parsed.b64Json) {
      images.push(parsed);
    }
  }
  return { images, raw };
}

export async function generateImage(
  opts: GenerateImageOptions,
): Promise<ImageGenerationResult> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);

  const body: Record<string, unknown> = {
    model: opts.model ?? 'gpt-image-1',
    prompt: opts.prompt,
    n: opts.n ?? 1,
    size: opts.size ?? '1024x1024',
  };
  if (opts.quality) {
    body.quality = opts.quality;
  }
  if (opts.responseFormat) {
    body.response_format = opts.responseFormat;
  }

  const response = await fetcher(`${baseUrl}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildAuthHeaders(opts.apiKey),
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const raw = (await response.json()) as Record<string, unknown>;
  return parseImagesResponse(raw);
}

export async function editImage(opts: EditImageOptions): Promise<ImageGenerationResult> {
  const baseUrl = resolveProviderBaseUrl(opts.providerId ?? 'tooken-club', opts.baseUrl);
  const fetcher = getEffectiveFetch(opts.fetchImpl);
  const img = stripDataUrlPrefix(opts.imageBase64, opts.mimeType ?? 'image/png');
  const transport = opts.transport ?? 'multipart';

  let response: Response;
  if (transport === 'json') {
    const payload: Record<string, unknown> = {
      model: opts.model ?? 'gpt-image-1',
      prompt: opts.prompt,
      image: `data:${img.mimeType};base64,${img.base64}`,
      n: opts.n ?? 1,
      size: opts.size ?? '1024x1024',
    };
    if (opts.maskBase64) {
      const mask = stripDataUrlPrefix(opts.maskBase64, opts.maskMimeType ?? 'image/png');
      payload.mask = `data:${mask.mimeType};base64,${mask.base64}`;
    }
    if (opts.responseFormat) {
      payload.response_format = opts.responseFormat;
    }

    response = await fetcher(`${baseUrl}/images/edits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...buildAuthHeaders(opts.apiKey),
      },
      body: JSON.stringify(payload),
      signal: opts.signal,
    });
  } else {
    const form = new FormData();
    const imageBytes = Buffer.from(img.base64, 'base64');
    form.append(
      'image',
      new Blob([imageBytes], { type: img.mimeType }),
      opts.filename ?? 'image.png',
    );
    if (opts.maskBase64) {
      const mask = stripDataUrlPrefix(opts.maskBase64, opts.maskMimeType ?? 'image/png');
      const maskBytes = Buffer.from(mask.base64, 'base64');
      form.append('mask', new Blob([maskBytes], { type: mask.mimeType }), 'mask.png');
    }
    form.append('model', opts.model ?? 'gpt-image-1');
    form.append('prompt', opts.prompt);
    form.append('n', String(opts.n ?? 1));
    form.append('size', opts.size ?? '1024x1024');
    if (opts.responseFormat) {
      form.append('response_format', opts.responseFormat);
    }

    response = await fetcher(`${baseUrl}/images/edits`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...buildAuthHeaders(opts.apiKey),
      },
      body: form,
      signal: opts.signal,
    });
  }

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const raw = (await response.json()) as Record<string, unknown>;
  return parseImagesResponse(raw);
}

/**
 * Vision OCR helper exported for optional use by the `translator` module.
 */
export async function analyzeImageWithAi(
  opts: AnalyzeImageOptions,
): Promise<AnalyzeImageResult> {
  const providerId = opts.providerId ?? 'tooken-club';
  const preset = getProviderPreset(providerId);
  const baseUrl = resolveProviderBaseUrl(providerId, opts.baseUrl);
  const model = opts.model?.trim() || preset.defaultModel;
  const img = stripDataUrlPrefix(opts.imageBase64, opts.mimeType ?? 'image/png');
  const dataUrl = `data:${img.mimeType};base64,${img.base64}`;
  const prompt =
    opts.prompt?.trim() ||
    'Извлеки весь видимый текст с изображения и переведи его на русский язык. Сохраняй порядок строк.';

  const fetcher = getEffectiveFetch(opts.fetchImpl);
  const response = await fetcher(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildAuthHeaders(opts.apiKey),
    },
    body: JSON.stringify({
      model,
      max_tokens: opts.maxTokens ?? 1500,
      stream: false,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await readHttpError(response, opts.apiKey);
  }

  const raw = (await response.json()) as Record<string, unknown>;
  const choices = Array.isArray(raw.choices) ? raw.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  const text = extractTextFromChoiceContent(message?.content);

  return {
    text,
    model: typeof raw.model === 'string' ? raw.model : model,
    raw,
  };
}
