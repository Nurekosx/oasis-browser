import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import {
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  SkipForward,
  Sparkles,
  Square,
  TextSelect,
  Trash2,
  Upload,
} from 'lucide-react';

type AiTabId = 'chat' | 'agent' | 'images' | 'webchats' | 'settings';
type AiApiMode = 'chat' | 'responses' | 'messages';
type AiProviderId =
  | 'tooken-club'
  | 'lm-studio'
  | 'ollama'
  | 'openai'
  | 'gemini'
  | 'deepseek'
  | 'custom';

interface AiProviderPreset {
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

interface WebChatPreset {
  id: 'chatgpt' | 'deepseek' | 'claude' | 'alice';
  name: string;
  url: string;
  description: string;
}

interface AiAgentsConfig {
  providerId: AiProviderId;
  customBaseUrl: string;
  model: string;
  apiMode: AiApiMode;
  imageModel: string;
  systemPrompt: string;
}

interface AiModelInfo {
  id: string;
  ownedBy?: string;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  streaming?: boolean;
  error?: boolean;
}

type DomAgentAction =
  | { type: 'click'; index: number; reason: string; label?: string }
  | { type: 'type'; index: number; text: string; submit?: boolean; reason: string; label?: string }
  | { type: 'scroll'; direction: 'up' | 'down' | 'top' | 'bottom'; amount?: number; reason: string }
  | { type: 'navigate'; url: string; reason: string }
  | { type: 'extract'; query?: string; reason: string }
  | { type: 'done'; summary: string; reason?: string };

interface IndexedDomElement {
  index: number;
  tag: string;
  text: string;
  placeholder?: string;
  ariaLabel?: string;
}

interface PendingAgentAction {
  id: string;
  goal: string;
  action: DomAgentAction;
  targetElement?: IndexedDomElement;
  createdAt: number;
}

interface AgentStepRecord {
  id: string;
  action: DomAgentAction;
  status: 'executed' | 'skipped' | 'stopped' | 'error';
  message?: string;
  timestamp: number;
}

interface DomAgentState {
  phase: 'idle' | 'planning' | 'awaiting-confirmation' | 'executing' | 'stopped' | 'done' | 'error';
  goal: string;
  elementsCount: number;
  pendingAction: PendingAgentAction | null;
  history: AgentStepRecord[];
  summary?: string;
  error?: string;
}

interface GeneratedImageItem {
  url?: string;
  b64Json?: string;
  revisedPrompt?: string;
}

interface ConfigResponse {
  config: AiAgentsConfig;
  providers: AiProviderPreset[];
  webChats: WebChatPreset[];
  hasKeys: Record<AiProviderId, boolean>;
  agentState?: DomAgentState;
}

const DEFAULT_PROVIDERS: AiProviderPreset[] = [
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
    description: 'Главный провайдер: models, chat, responses, messages, images.',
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
    description: 'Локальный сервер LM Studio на вашем ПК.',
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
    description: 'Локальная Ollama (OpenAI-совместимый API).',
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
    description: 'Google Gemini (OpenAI-совместимый endpoint).',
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
    description: 'API DeepSeek.',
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
    description: 'Произвольный OpenAI-совместимый endpoint.',
  },
];

const DEFAULT_WEB_CHATS: WebChatPreset[] = [
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com', description: 'Веб-интерфейс OpenAI без API-ключа.' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com', description: 'Быстрый веб-чат DeepSeek.' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai', description: 'Веб-чат Anthropic Claude.' },
  { id: 'alice', name: 'Алиса', url: 'https://alice.yandex.ru', description: 'Русскоязычный ассистент Яндекса.' },
];

const DEFAULT_CONFIG: AiAgentsConfig = {
  providerId: 'tooken-club',
  customBaseUrl: '',
  model: 'gpt-4o-mini',
  apiMode: 'chat',
  imageModel: 'gpt-image-1',
  systemPrompt:
    'Ты — спокойный и лаконичный ИИ-ассистент внутри браузера «Оазис». Отвечай на русском языке, чётко и по делу.',
};

const EMPTY_AGENT_STATE: DomAgentState = {
  phase: 'idle',
  goal: '',
  elementsCount: 0,
  pendingAction: null,
  history: [],
};

const TABS: Array<{ id: AiTabId; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Чат', icon: MessageSquare },
  { id: 'agent', label: 'Агент', icon: Bot },
  { id: 'images', label: 'Картинки', icon: ImageIcon },
  { id: 'webchats', label: 'Веб-чаты', icon: Globe },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

function safeInvoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  if (typeof window === 'undefined' || !window.oasis?.invoke) {
    return Promise.reject(new Error('IPC-мост браузера «Оазис» недоступен'));
  }
  return window.oasis.invoke<T>(channel, ...args);
}

function safeSubscribe(channel: string, listener: (...args: unknown[]) => void): () => void {
  if (typeof window === 'undefined' || !window.oasis?.on) {
    return () => {};
  }
  try {
    return window.oasis.on(channel, listener);
  } catch {
    return () => {};
  }
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function actionTypeLabel(action: DomAgentAction): string {
  switch (action.type) {
    case 'click':
      return 'Клик по элементу';
    case 'type':
      return 'Ввод текста';
    case 'navigate':
      return 'Переход по ссылке';
    case 'scroll':
      return 'Прокрутка';
    case 'extract':
      return 'Чтение страницы';
    case 'done':
      return 'Завершено';
  }
}

function agentPhaseLabel(phase: DomAgentState['phase']): string {
  switch (phase) {
    case 'idle':
      return 'Ожидание';
    case 'planning':
      return 'Анализ страницы…';
    case 'awaiting-confirmation':
      return 'Ждёт подтверждения';
    case 'executing':
      return 'Выполняется…';
    case 'stopped':
      return 'Остановлен';
    case 'done':
      return 'Завершён';
    case 'error':
      return 'Ошибка';
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения'));
    reader.readAsDataURL(file);
  });
}

export function AiSidebarPanel() {
  const [activeTab, setActiveTab] = useState<AiTabId>('chat');
  const [providers, setProviders] = useState<AiProviderPreset[]>(DEFAULT_PROVIDERS);
  const [webChats, setWebChats] = useState<WebChatPreset[]>(DEFAULT_WEB_CHATS);
  const [config, setConfig] = useState<AiAgentsConfig>(DEFAULT_CONFIG);
  const [hasKeys, setHasKeys] = useState<Partial<Record<AiProviderId, boolean>>>({});
  const [models, setModels] = useState<AiModelInfo[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [includePageContext, setIncludePageContext] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Agent state
  const [agentGoal, setAgentGoal] = useState('');
  const [agentState, setAgentState] = useState<DomAgentState>(EMPTY_AGENT_STATE);
  const [agentBusy, setAgentBusy] = useState(false);

  // Images state
  const [imageMode, setImageMode] = useState<'generate' | 'edit'>('generate');
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageSize, setImageSize] = useState('1024x1024');
  const [sourceImageDataUrl, setSourceImageDataUrl] = useState<string>('');
  const [sourceImageName, setSourceImageName] = useState<string>('');
  const [maskDataUrl, setMaskDataUrl] = useState<string>('');
  const [generatedImages, setGeneratedImages] = useState<GeneratedImageItem[]>([]);
  const [imageBusy, setImageBusy] = useState(false);

  // Settings key input (never pre-filled from main process)
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const currentProvider =
    providers.find((p) => p.id === config.providerId) ?? providers[0];
  const currentHasKey = Boolean(hasKeys[config.providerId]);

  const loadConfig = useCallback(async () => {
    try {
      const data = await safeInvoke<ConfigResponse>('ai:get-config');
      if (data?.config) setConfig(data.config);
      if (Array.isArray(data?.providers) && data.providers.length > 0) setProviders(data.providers);
      if (Array.isArray(data?.webChats) && data.webChats.length > 0) setWebChats(data.webChats);
      if (data?.hasKeys) setHasKeys(data.hasKeys);
      if (data?.agentState) setAgentState(data.agentState);
    } catch {
      // Fallback: check key status using standard OASIS_IPC channel.
      try {
        const has = await safeInvoke<boolean>('ai:has-key', 'tooken-club');
        setHasKeys((prev) => ({ ...prev, 'tooken-club': Boolean(has) }));
      } catch {
        // Module may not be mounted yet.
      }
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    const unsubStream = safeSubscribe('ai:stream-chunk', (payload: unknown) => {
      const evt = payload as { requestId?: string; delta?: string; done?: boolean; model?: string };
      if (!evt?.requestId || evt.requestId !== activeRequestIdRef.current) {
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === `assistant-${evt.requestId}`
            ? {
                ...m,
                content: evt.delta ? m.content + evt.delta : m.content,
                model: evt.model ?? m.model,
                streaming: !evt.done,
              }
            : m,
        ),
      );
      if (evt.done) {
        activeRequestIdRef.current = null;
        setChatBusy(false);
      }
    });

    const unsubAgent = safeSubscribe('ai:agent-state', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        setAgentState(payload as DomAgentState);
      }
    });

    return () => {
      unsubStream();
      unsubAgent();
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const showTempNotice = (text: string) => {
    setNotice(text);
    setErrorBanner(null);
    window.setTimeout(() => {
      setNotice((prev) => (prev === text ? null : prev));
    }, 3200);
  };

  const persistConfigPatch = async (patch: Partial<AiAgentsConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    try {
      const res = await safeInvoke<{ config: AiAgentsConfig; hasKeys: Record<AiProviderId, boolean> }>(
        'ai:set-config',
        patch,
      );
      if (res?.config) setConfig(res.config);
      if (res?.hasKeys) setHasKeys(res.hasKeys);
    } catch (err) {
      setErrorBanner(formatError(err));
    }
  };

  const sendPrompt = async (
    userText: string,
    opts?: { includeContext?: boolean; apiMode?: AiApiMode },
  ) => {
    const text = userText.trim();
    if (!text || chatBusy) return;

    setErrorBanner(null);
    const reqId = `${Date.now()}`;
    const userMsg: ChatMessageItem = { id: `user-${reqId}`, role: 'user', content: text };
    const assistantMsg: ChatMessageItem = {
      id: `assistant-${reqId}`,
      role: 'assistant',
      content: '',
      model: config.model,
      streaming: true,
    };

    const nextHistory = [
      ...messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: text },
    ];

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setChatInput('');
    setChatBusy(true);
    activeRequestIdRef.current = reqId;

    try {
      const mode = opts?.apiMode ?? config.apiMode;
      const result = await safeInvoke<{
        content: string;
        model?: string;
      }>('ai:chat', {
        requestId: reqId,
        messages: nextHistory,
        model: config.model,
        providerId: config.providerId,
        customBaseUrl: config.customBaseUrl,
        apiMode: mode,
        stream: mode === 'chat',
        includePageContext: opts?.includeContext ?? includePageContext,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsg.id
            ? {
                ...m,
                content: result?.content || m.content || '(Пустой ответ)',
                model: result?.model ?? m.model,
                streaming: false,
              }
            : m,
        ),
      );
    } catch (err) {
      const msg = formatError(err);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsg.id
            ? { ...m, content: msg, streaming: false, error: true }
            : m,
        ),
      );
    } finally {
      activeRequestIdRef.current = null;
      setChatBusy(false);
    }
  };

  const handleSummarizePage = async () => {
    if (chatBusy) return;
    setErrorBanner(null);
    const reqId = `sum-${Date.now()}`;
    const userMsg: ChatMessageItem = {
      id: `user-${reqId}`,
      role: 'user',
      content: 'Сделай краткую выжимку активной вкладки',
    };
    const assistantMsg: ChatMessageItem = {
      id: `assistant-${reqId}`,
      role: 'assistant',
      content: '',
      model: config.model,
      streaming: true,
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setChatBusy(true);
    activeRequestIdRef.current = reqId;

    try {
      const result = await safeInvoke<{ content: string; model?: string }>('ai:summarize-page', {
        requestId: reqId,
        providerId: config.providerId,
        customBaseUrl: config.customBaseUrl,
        model: config.model,
        stream: true,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsg.id
            ? {
                ...m,
                content: result?.content || m.content || '(Пустой ответ)',
                model: result?.model ?? m.model,
                streaming: false,
              }
            : m,
        ),
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsg.id
            ? { ...m, content: formatError(err), streaming: false, error: true }
            : m,
        ),
      );
    } finally {
      activeRequestIdRef.current = null;
      setChatBusy(false);
    }
  };

  const handleExplainSelection = async () => {
    if (chatBusy) return;
    setErrorBanner(null);
    try {
      const sel = await safeInvoke<{ text: string; title: string; url: string }>(
        'ai:extract-selection',
      );
      if (!sel?.text) {
        setErrorBanner('Выделите текст на активной вкладке и нажмите кнопку ещё раз.');
        return;
      }
      await sendPrompt(`Объясни простыми словами выделенный фрагмент:\n\n«${sel.text}»`, {
        includeContext: false,
      });
    } catch (err) {
      setErrorBanner(formatError(err));
    }
  };

  const handleStopChat = async () => {
    activeRequestIdRef.current = null;
    setChatBusy(false);
    try {
      await safeInvoke('ai:stop-chat');
    } catch {
      // Ignore if channel is not wired yet.
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard denial.
    }
  };

  const handleChatKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendPrompt(chatInput);
    }
  };

  // Agent handlers
  const handleStartAgent = async () => {
    const goal = agentGoal.trim();
    if (!goal || agentBusy) return;
    setErrorBanner(null);
    setAgentBusy(true);
    try {
      const state = await safeInvoke<DomAgentState>('ai:agent-start', { goal });
      if (state) setAgentState(state);
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setAgentBusy(false);
    }
  };

  const handleConfirmAgent = async (decision: 'execute' | 'skip' | 'stop') => {
    const actionId = agentState.pendingAction?.id;
    setErrorBanner(null);
    setAgentBusy(true);
    try {
      const res = await safeInvoke<{ state?: DomAgentState }>('ai:agent-confirm', {
        decision,
        actionId,
      });
      if (res?.state) setAgentState(res.state);
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setAgentBusy(false);
    }
  };

  const handleStopAgent = async () => {
    setErrorBanner(null);
    try {
      const state = await safeInvoke<DomAgentState>('ai:agent-stop');
      if (state) setAgentState(state);
    } catch (err) {
      setErrorBanner(formatError(err));
    }
  };

  // Image handlers
  const handlePickImage = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: 'source' | 'mask',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (kind === 'source') {
        setSourceImageDataUrl(dataUrl);
        setSourceImageName(file.name);
      } else {
        setMaskDataUrl(dataUrl);
      }
    } catch (err) {
      setErrorBanner(formatError(err));
    }
  };

  const handleRunImage = async () => {
    if (!imagePrompt.trim() || imageBusy) return;
    if (imageMode === 'edit' && !sourceImageDataUrl) {
      setErrorBanner('Выберите исходное изображение для редактирования.');
      return;
    }
    setErrorBanner(null);
    setImageBusy(true);
    try {
      const res =
        imageMode === 'generate'
          ? await safeInvoke<{ images: GeneratedImageItem[] }>('ai:generate-image', {
              prompt: imagePrompt.trim(),
              model: config.imageModel || 'gpt-image-1',
              size: imageSize,
              providerId: config.providerId,
              customBaseUrl: config.customBaseUrl,
            })
          : await safeInvoke<{ images: GeneratedImageItem[] }>('ai:edit-image', {
              prompt: imagePrompt.trim(),
              imageBase64: sourceImageDataUrl,
              filename: sourceImageName || 'image.png',
              maskBase64: maskDataUrl || undefined,
              model: config.imageModel || 'gpt-image-1',
              size: imageSize,
              providerId: config.providerId,
              customBaseUrl: config.customBaseUrl,
            });
      setGeneratedImages(Array.isArray(res?.images) ? res.images : []);
      if (!res?.images?.length) {
        showTempNotice('Ответ получен, но изображений не найдено.');
      }
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setImageBusy(false);
    }
  };

  // Web chats handler
  const handleOpenWebChat = async (preset: WebChatPreset) => {
    setErrorBanner(null);
    try {
      await safeInvoke('ai:open-web-chat', preset.id);
      showTempNotice(`Открыта вкладка: ${preset.name}`);
    } catch (err) {
      setErrorBanner(formatError(err));
    }
  };

  // Settings handlers
  const handleLoadModels = async () => {
    setErrorBanner(null);
    setModelsLoading(true);
    try {
      const list = await safeInvoke<AiModelInfo[]>('ai:list-models', {
        providerId: config.providerId,
        customBaseUrl: config.customBaseUrl,
      });
      const safeList = Array.isArray(list) ? list : [];
      setModels(safeList);
      if (safeList.length > 0 && !safeList.some((m) => m.id === config.model)) {
        await persistConfigPatch({ model: safeList[0].id });
      }
      showTempNotice(`Загружено моделей: ${safeList.length}`);
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setModelsLoading(false);
    }
  };

  const handleSaveKey = async () => {
    setErrorBanner(null);
    setSavingKey(true);
    try {
      const res = await safeInvoke<{ hasKey: boolean }>('ai:save-key', {
        providerId: config.providerId,
        apiKey: apiKeyDraft,
      });
      setHasKeys((prev) => ({ ...prev, [config.providerId]: Boolean(res?.hasKey) }));
      setApiKeyDraft('');
      showTempNotice(
        res?.hasKey
          ? `Ключ для ${currentProvider.name} зашифрован (safeStorage)`
          : `Ключ для ${currentProvider.name} удалён`,
      );
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setSavingKey(false);
    }
  };

  const handleDeleteKey = async () => {
    setApiKeyDraft('');
    setSavingKey(true);
    setErrorBanner(null);
    try {
      await safeInvoke('ai:save-key', { providerId: config.providerId, apiKey: '' });
      setHasKeys((prev) => ({ ...prev, [config.providerId]: false }));
      showTempNotice(`Ключ для ${currentProvider.name} удалён`);
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setSavingKey(false);
    }
  };

  const pendingAction = agentState.pendingAction;

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-2.5"
      style={{ color: 'var(--oasis-text)' }}
    >
      {/* Header badge */}
      <div
        className="flex items-center justify-between rounded-xl border px-2.5 py-2"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
            style={{
              background: 'var(--oasis-accent-soft)',
              color: 'var(--oasis-accent)',
            }}
          >
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold">{currentProvider.name}</div>
            <div
              className="truncate text-[10px]"
              style={{ color: 'var(--oasis-text-subtle)' }}
            >
              {config.model}
            </div>
          </div>
        </div>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
          style={{
            background:
              currentHasKey || !currentProvider.requiresKey
                ? 'var(--oasis-accent-soft)'
                : 'var(--oasis-warn-soft)',
            color:
              currentHasKey || !currentProvider.requiresKey
                ? 'var(--oasis-accent)'
                : 'var(--oasis-warn)',
          }}
        >
          {currentProvider.isLocal
            ? 'Локально'
            : currentHasKey
              ? 'Ключ DPAPI'
              : currentProvider.requiresKey
                ? 'Нужен ключ'
                : 'Готов'}
        </span>
      </div>

      {/* Mode tabs */}
      <div
        className="grid grid-cols-5 gap-1 rounded-xl border p-1"
        style={{
          background: 'var(--oasis-surface)',
          borderColor: 'var(--oasis-border)',
        }}
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              title={tab.label}
              className="flex cursor-pointer flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-medium transition-colors"
              style={{
                background: active ? 'var(--oasis-accent-soft)' : 'transparent',
                color: active ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
              }}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Status notices */}
      {errorBanner && (
        <div
          className="rounded-xl border px-3 py-2 text-[11px] leading-snug"
          style={{
            background: 'var(--oasis-danger-soft)',
            borderColor: 'var(--oasis-danger)',
            color: 'var(--oasis-danger)',
          }}
        >
          {errorBanner}
        </div>
      )}
      {notice && (
        <div
          className="rounded-xl border px-3 py-1.5 text-[11px]"
          style={{
            background: 'var(--oasis-accent-soft)',
            borderColor: 'var(--oasis-border)',
            color: 'var(--oasis-accent)',
          }}
        >
          {notice}
        </div>
      )}

      {/* TAB: CHAT */}
      {activeTab === 'chat' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={chatBusy}
              onClick={() => void handleSummarizePage()}
              className="flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            >
              <FileText className="h-3 w-3" style={{ color: 'var(--oasis-accent)' }} />
              Выжимка вкладки
            </button>
            <button
              type="button"
              disabled={chatBusy}
              onClick={() => void handleExplainSelection()}
              className="flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            >
              <TextSelect className="h-3 w-3" style={{ color: 'var(--oasis-accent)' }} />
              Объяснить выделенное
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px]">
            <label
              className="flex cursor-pointer items-center gap-1.5"
              style={{ color: 'var(--oasis-text-muted)' }}
            >
              <input
                type="checkbox"
                checked={includePageContext}
                onChange={(e) => setIncludePageContext(e.target.checked)}
                className="accent-[var(--oasis-accent)]"
              />
              Контекст вкладки
            </label>

            <div className="flex items-center gap-1">
              {(['chat', 'responses', 'messages'] as AiApiMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void persistConfigPatch({ apiMode: mode })}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    background:
                      config.apiMode === mode ? 'var(--oasis-accent-soft)' : 'transparent',
                    color:
                      config.apiMode === mode
                        ? 'var(--oasis-accent)'
                        : 'var(--oasis-text-subtle)',
                  }}
                >
                  {mode === 'chat' ? 'Chat' : mode === 'responses' ? 'Resp' : 'Claude'}
                </button>
              ))}
            </div>
          </div>

          <div
            className="oasis-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-xl border p-2.5"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            {messages.length === 0 ? (
              <div
                className="my-auto px-2 text-center text-xs leading-relaxed"
                style={{ color: 'var(--oasis-text-subtle)' }}
              >
                Задайте вопрос по текущей вкладке или выберите быстрое действие сверху.
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1 rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    msg.role === 'user' ? 'ml-6' : 'mr-2'
                  }`}
                  style={{
                    background: msg.error
                      ? 'var(--oasis-danger-soft)'
                      : msg.role === 'user'
                        ? 'var(--oasis-accent-soft)'
                        : 'var(--oasis-surface-hover)',
                    color: msg.error ? 'var(--oasis-danger)' : 'var(--oasis-text)',
                  }}
                >
                  <div className="whitespace-pre-wrap break-words">
                    {msg.content}
                    {msg.streaming && (
                      <span
                        className="ml-1 inline-block h-3 w-1.5 animate-pulse rounded-sm align-middle"
                        style={{ background: 'var(--oasis-accent)' }}
                      />
                    )}
                  </div>
                  {msg.role === 'assistant' && !msg.streaming && msg.content && (
                    <div className="flex items-center justify-between pt-0.5 text-[10px]">
                      <span style={{ color: 'var(--oasis-text-subtle)' }}>
                        {msg.model ?? ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.id, msg.content)}
                        className="flex cursor-pointer items-center gap-1 rounded px-1 py-0.5"
                        style={{ color: 'var(--oasis-text-muted)' }}
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="flex flex-col gap-1.5">
            <textarea
              rows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={handleChatKeyDown}
              placeholder="Спросите ассистента… (Enter — отправить)"
              className="w-full resize-none rounded-xl border px-3 py-2 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={messages.length === 0 || chatBusy}
                onClick={() => setMessages([])}
                className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] disabled:opacity-40"
                style={{ color: 'var(--oasis-text-subtle)' }}
              >
                <Trash2 className="h-3 w-3" />
                Очистить
              </button>
              {chatBusy ? (
                <button
                  type="button"
                  onClick={() => void handleStopChat()}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                  style={{
                    background: 'var(--oasis-danger-soft)',
                    color: 'var(--oasis-danger)',
                  }}
                >
                  <Square className="h-3 w-3" />
                  Стоп
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!chatInput.trim()}
                  onClick={() => void sendPrompt(chatInput)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-45"
                  style={{
                    background: 'var(--oasis-accent)',
                    color: 'var(--oasis-accent-text)',
                  }}
                >
                  <Send className="h-3 w-3" />
                  Отправить
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: AGENT */}
      {activeTab === 'agent' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          <div
            className="flex flex-col gap-2 rounded-xl border p-3"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Активный DOM-агент</span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  background:
                    agentState.phase === 'awaiting-confirmation'
                      ? 'var(--oasis-warn-soft)'
                      : 'var(--oasis-accent-soft)',
                  color:
                    agentState.phase === 'awaiting-confirmation'
                      ? 'var(--oasis-warn)'
                      : 'var(--oasis-accent)',
                }}
              >
                {agentPhaseLabel(agentState.phase)}
              </span>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--oasis-text-muted)' }}>
              Любой клик, ввод текста или переход выполняется только после вашего нажатия «Выполнить».
            </p>
            <textarea
              rows={2}
              value={agentGoal}
              onChange={(e) => setAgentGoal(e.target.value)}
              placeholder="Опишите цель, например: «Найди форму поиска и открой раздел документации»"
              className="w-full resize-none rounded-lg border px-2.5 py-2 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
              }}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={agentBusy || !agentGoal.trim()}
                onClick={() => void handleStartAgent()}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-45"
                style={{
                  background: 'var(--oasis-accent)',
                  color: 'var(--oasis-accent-text)',
                }}
              >
                {agentBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Bot className="h-3.5 w-3.5" />
                )}
                Запустить
              </button>
              <button
                type="button"
                onClick={() => void handleStopAgent()}
                className="flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium"
                style={{
                  borderColor: 'var(--oasis-danger)',
                  color: 'var(--oasis-danger)',
                }}
              >
                <Square className="h-3 w-3" />
                Стоп
              </button>
            </div>
          </div>

          {/* Mandatory Confirmation Card */}
          {pendingAction && (
            <div
              className="oasis-fade-in flex flex-col gap-2 rounded-xl border p-3"
              style={{
                background: 'var(--oasis-warn-soft)',
                borderColor: 'var(--oasis-warn)',
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold" style={{ color: 'var(--oasis-warn)' }}>
                  Подтверждение: {actionTypeLabel(pendingAction.action)}
                </span>
                {'index' in pendingAction.action && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      background: 'var(--oasis-accent)',
                      color: 'var(--oasis-accent-text)',
                    }}
                  >
                    [{pendingAction.action.index}]
                  </span>
                )}
              </div>

              <div className="space-y-1 text-[11px]" style={{ color: 'var(--oasis-text)' }}>
                {pendingAction.targetElement && (
                  <div>
                    Элемент:{' '}
                    <code>&lt;{pendingAction.targetElement.tag}&gt;</code>{' '}
                    {pendingAction.targetElement.text ||
                      pendingAction.targetElement.ariaLabel ||
                      pendingAction.targetElement.placeholder ||
                      ''}
                  </div>
                )}
                {pendingAction.action.type === 'type' && (
                  <div>
                    Текст: <code>{pendingAction.action.text}</code>
                    {pendingAction.action.submit ? ' (с отправкой формы)' : ''}
                  </div>
                )}
                {pendingAction.action.type === 'navigate' && (
                  <div className="break-all">
                    URL: <code>{pendingAction.action.url}</code>
                  </div>
                )}
                <div style={{ color: 'var(--oasis-text-muted)' }}>
                  Причина: {pendingAction.action.reason}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={agentBusy}
                  onClick={() => void handleConfirmAgent('execute')}
                  className="flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                  style={{
                    background: 'var(--oasis-accent)',
                    color: 'var(--oasis-accent-text)',
                  }}
                >
                  <Check className="h-3.5 w-3.5" />
                  Выполнить
                </button>
                <button
                  type="button"
                  disabled={agentBusy}
                  onClick={() => void handleConfirmAgent('skip')}
                  className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium disabled:opacity-50"
                  style={{
                    background: 'var(--oasis-surface)',
                    borderColor: 'var(--oasis-border-strong)',
                    color: 'var(--oasis-text)',
                  }}
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Пропустить
                </button>
                <button
                  type="button"
                  disabled={agentBusy}
                  onClick={() => void handleConfirmAgent('stop')}
                  className="flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium disabled:opacity-50"
                  style={{
                    background: 'var(--oasis-danger-soft)',
                    color: 'var(--oasis-danger)',
                  }}
                >
                  <Square className="h-3 w-3" />
                  Стоп
                </button>
              </div>
            </div>
          )}

          {agentState.summary && (
            <div
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: 'var(--oasis-accent-soft)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            >
              {agentState.summary}
            </div>
          )}

          {agentState.error && (
            <div
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: 'var(--oasis-danger-soft)',
                borderColor: 'var(--oasis-danger)',
                color: 'var(--oasis-danger)',
              }}
            >
              {agentState.error}
            </div>
          )}

          <div
            className="oasis-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-xl border p-2.5"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div
              className="text-[10px] font-medium"
              style={{ color: 'var(--oasis-text-subtle)' }}
            >
              Журнал шагов ({agentState.history.length}) · размечено элементов: {agentState.elementsCount}
            </div>
            {agentState.history.length === 0 ? (
              <div className="py-4 text-center text-[11px]" style={{ color: 'var(--oasis-text-subtle)' }}>
                Здесь появятся выполненные и пропущенные действия.
              </div>
            ) : (
              agentState.history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg px-2.5 py-1.5 text-[11px]"
                  style={{ background: 'var(--oasis-surface-hover)' }}
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>{actionTypeLabel(item.action)}</span>
                    <span
                      className="text-[10px]"
                      style={{
                        color:
                          item.status === 'executed'
                            ? 'var(--oasis-accent)'
                            : item.status === 'error'
                              ? 'var(--oasis-danger)'
                              : 'var(--oasis-warn)',
                      }}
                    >
                      {item.status === 'executed'
                        ? 'выполнено'
                        : item.status === 'skipped'
                          ? 'пропущено'
                          : item.status === 'stopped'
                            ? 'остановлено'
                            : 'ошибка'}
                    </span>
                  </div>
                  {item.message && (
                    <div className="mt-0.5 text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                      {item.message}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: IMAGES */}
      {activeTab === 'images' && (
        <div className="oasis-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border p-1"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setImageMode('generate')}
              className="cursor-pointer rounded-lg py-1.5 text-xs font-medium"
              style={{
                background: imageMode === 'generate' ? 'var(--oasis-accent-soft)' : 'transparent',
                color:
                  imageMode === 'generate' ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
              }}
            >
              Генерация
            </button>
            <button
              type="button"
              onClick={() => setImageMode('edit')}
              className="cursor-pointer rounded-lg py-1.5 text-xs font-medium"
              style={{
                background: imageMode === 'edit' ? 'var(--oasis-accent-soft)' : 'transparent',
                color: imageMode === 'edit' ? 'var(--oasis-accent)' : 'var(--oasis-text-muted)',
              }}
            >
              Редактирование
            </button>
          </div>

          <div
            className="flex flex-col gap-2 rounded-xl border p-3"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div className="text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
              {imageMode === 'generate'
                ? 'POST /images/generations через Tooken Club / OpenAI'
                : 'POST /images/edits через Tooken Club / OpenAI'}
            </div>

            {imageMode === 'edit' && (
              <div className="flex flex-col gap-1.5">
                <label
                  className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-[11px]"
                  style={{
                    borderColor: 'var(--oasis-border-strong)',
                    color: 'var(--oasis-text-muted)',
                  }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{sourceImageName || 'Загрузить исходное изображение'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handlePickImage(e, 'source')}
                    className="hidden"
                  />
                </label>
                <label
                  className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-1.5 text-[10px]"
                  style={{
                    borderColor: 'var(--oasis-border)',
                    color: 'var(--oasis-text-subtle)',
                  }}
                >
                  <span>{maskDataUrl ? 'Маска загружена' : 'Добавить маску (необязательно)'}</span>
                  <input
                    type="file"
                    accept="image/png"
                    onChange={(e) => void handlePickImage(e, 'mask')}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            <textarea
              rows={3}
              value={imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
              placeholder={
                imageMode === 'generate'
                  ? 'Опишите изображение…'
                  : 'Опишите, что изменить на картинке…'
              }
              className="w-full resize-none rounded-lg border px-2.5 py-2 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={config.imageModel}
                onChange={(e) => setConfig((prev) => ({ ...prev, imageModel: e.target.value }))}
                onBlur={() => void persistConfigPatch({ imageModel: config.imageModel })}
                placeholder="gpt-image-1"
                className="rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              />
              <select
                value={imageSize}
                onChange={(e) => setImageSize(e.target.value)}
                className="rounded-lg border px-2 py-1.5 text-[11px] outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border)',
                  color: 'var(--oasis-text)',
                }}
              >
                <option value="1024x1024">1024×1024</option>
                <option value="1024x1536">1024×1536</option>
                <option value="1536x1024">1536×1024</option>
                <option value="512x512">512×512</option>
              </select>
            </div>

            <button
              type="button"
              disabled={imageBusy || !imagePrompt.trim()}
              onClick={() => void handleRunImage()}
              className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-45"
              style={{
                background: 'var(--oasis-accent)',
                color: 'var(--oasis-accent-text)',
              }}
            >
              {imageBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              {imageMode === 'generate' ? 'Сгенерировать' : 'Отредактировать'}
            </button>
          </div>

          {generatedImages.map((img, i) => {
            const src = img.url || (img.b64Json ? `data:image/png;base64,${img.b64Json}` : '');
            if (!src) return null;
            return (
              <div
                key={`${i}-${src.slice(0, 24)}`}
                className="flex flex-col gap-1.5 rounded-xl border p-2"
                style={{
                  background: 'var(--oasis-surface)',
                  borderColor: 'var(--oasis-border)',
                }}
              >
                <img
                  src={src}
                  alt={img.revisedPrompt ?? imagePrompt}
                  className="w-full rounded-lg object-contain"
                />
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="truncate" style={{ color: 'var(--oasis-text-subtle)' }}>
                    {img.revisedPrompt ?? 'Готово'}
                  </span>
                  <a
                    href={src}
                    download={`oasis-ai-${i + 1}.png`}
                    className="flex shrink-0 items-center gap-1 rounded px-2 py-1 font-medium"
                    style={{
                      background: 'var(--oasis-accent-soft)',
                      color: 'var(--oasis-accent)',
                    }}
                  >
                    <Download className="h-3 w-3" />
                    Скачать
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB: WEB CHATS */}
      {activeTab === 'webchats' && (
        <div className="oasis-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          <div className="px-1 text-[11px]" style={{ color: 'var(--oasis-text-muted)' }}>
            Открываются во встроенной вкладке «Оазиса» без API-ключей.
          </div>
          {webChats.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => void handleOpenWebChat(preset)}
              className="flex cursor-pointer items-center justify-between rounded-xl border p-3 text-left transition-colors"
              style={{
                background: 'var(--oasis-surface)',
                borderColor: 'var(--oasis-border)',
              }}
            >
              <div className="min-w-0 pr-2">
                <div className="text-xs font-semibold" style={{ color: 'var(--oasis-text)' }}>
                  {preset.name}
                </div>
                <div
                  className="mt-0.5 text-[11px]"
                  style={{ color: 'var(--oasis-text-muted)' }}
                >
                  {preset.description}
                </div>
              </div>
              <ExternalLink
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--oasis-accent)' }}
              />
            </button>
          ))}
        </div>
      )}

      {/* TAB: SETTINGS */}
      {activeTab === 'settings' && (
        <div className="oasis-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
          <div
            className="flex flex-col gap-2 rounded-xl border p-3"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <label className="text-[11px] font-semibold">Провайдер ИИ</label>
            <select
              value={config.providerId}
              onChange={(e) => {
                const nextId = e.target.value as AiProviderId;
                const preset = providers.find((p) => p.id === nextId);
                setModels([]);
                void persistConfigPatch({
                  providerId: nextId,
                  model: preset?.defaultModel ?? config.model,
                  imageModel: preset?.defaultImageModel ?? config.imageModel,
                });
              }}
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
              }}
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isLocal ? ' (локально)' : ''}
                </option>
              ))}
            </select>
            <div className="text-[10px]" style={{ color: 'var(--oasis-text-subtle)' }}>
              {currentProvider.description}
            </div>

            {config.providerId === 'custom' && (
              <div className="flex flex-col gap-1 pt-1">
                <label className="text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
                  Base URL (например, https://example.com/v1)
                </label>
                <input
                  type="text"
                  value={config.customBaseUrl}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, customBaseUrl: e.target.value }))
                  }
                  onBlur={() =>
                    void persistConfigPatch({ customBaseUrl: config.customBaseUrl })
                  }
                  placeholder="https://api.example.com/v1"
                  className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    background: 'var(--oasis-input)',
                    borderColor: 'var(--oasis-border-strong)',
                    color: 'var(--oasis-text)',
                  }}
                />
              </div>
            )}
          </div>

          <div
            className="flex flex-col gap-2 rounded-xl border p-3"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--oasis-accent)' }} />
                API-ключ (safeStorage / DPAPI)
              </span>
              <span
                className="text-[10px]"
                style={{
                  color: currentHasKey ? 'var(--oasis-accent)' : 'var(--oasis-text-subtle)',
                }}
              >
                {currentHasKey
                  ? 'Сохранён'
                  : currentProvider.requiresKey
                    ? 'Не задан'
                    : 'Не требуется'}
              </span>
            </div>
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={currentHasKey ? '•••••••• (введите новый для замены)' : 'sk-...'}
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
              }}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingKey || !apiKeyDraft.trim()}
                onClick={() => void handleSaveKey()}
                className="flex flex-1 cursor-pointer items-center justify-center rounded-lg px-3 py-1.5 text-[11px] font-medium disabled:opacity-45"
                style={{
                  background: 'var(--oasis-accent)',
                  color: 'var(--oasis-accent-text)',
                }}
              >
                Сохранить ключ
              </button>
              {currentHasKey && (
                <button
                  type="button"
                  disabled={savingKey}
                  onClick={() => void handleDeleteKey()}
                  className="cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderColor: 'var(--oasis-danger)',
                    color: 'var(--oasis-danger)',
                  }}
                >
                  Удалить
                </button>
              )}
            </div>
          </div>

          <div
            className="flex flex-col gap-2 rounded-xl border p-3"
            style={{
              background: 'var(--oasis-surface)',
              borderColor: 'var(--oasis-border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold">Модель</label>
              <button
                type="button"
                disabled={modelsLoading}
                onClick={() => void handleLoadModels()}
                className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium disabled:opacity-50"
                style={{
                  background: 'var(--oasis-accent-soft)',
                  color: 'var(--oasis-accent)',
                }}
              >
                <RefreshCw className={`h-3 w-3 ${modelsLoading ? 'animate-spin' : ''}`} />
                Загрузить модели
              </button>
            </div>

            {models.length > 0 && (
              <select
                value={models.some((m) => m.id === config.model) ? config.model : ''}
                onChange={(e) => {
                  if (e.target.value) {
                    void persistConfigPatch({ model: e.target.value });
                  }
                }}
                className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                style={{
                  background: 'var(--oasis-input)',
                  borderColor: 'var(--oasis-border-strong)',
                  color: 'var(--oasis-text)',
                }}
              >
                <option value="">Выбрать из загруженных ({models.length})</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </select>
            )}

            <input
              type="text"
              value={config.model}
              onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))}
              onBlur={() => void persistConfigPatch({ model: config.model })}
              placeholder="gpt-4o-mini"
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border-strong)',
                color: 'var(--oasis-text)',
              }}
            />

            <label className="pt-1 text-[10px]" style={{ color: 'var(--oasis-text-muted)' }}>
              Системная инструкция
            </label>
            <textarea
              rows={3}
              value={config.systemPrompt}
              onChange={(e) => setConfig((prev) => ({ ...prev, systemPrompt: e.target.value }))}
              onBlur={() => void persistConfigPatch({ systemPrompt: config.systemPrompt })}
              className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
              style={{
                background: 'var(--oasis-input)',
                borderColor: 'var(--oasis-border)',
                color: 'var(--oasis-text)',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default AiSidebarPanel;
