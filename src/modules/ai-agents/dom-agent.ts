import type { ITabController } from '../../shared/host-contracts.ts';

export const MAX_PAGE_TEXT_CHARS = 12_000;
export const MAX_INDEXED_ELEMENTS = 60;
export const AI_AGENT_OVERLAY_ATTR = 'data-oasis-overlay="ai-agent"';
export const AI_AGENT_INDEX_ATTR = 'data-oasis-agent-index';

export interface PageContext {
  title: string;
  url: string;
  selectedText: string;
  textContent: string;
  truncated: boolean;
}

export interface SelectionContext {
  text: string;
  title: string;
  url: string;
}

export interface IndexedDomElement {
  index: number;
  tag: string;
  type?: string;
  role?: string;
  text: string;
  placeholder?: string;
  ariaLabel?: string;
  name?: string;
  href?: string;
}

export type DomAgentAction =
  | { type: 'click'; index: number; reason: string; label?: string }
  | { type: 'type'; index: number; text: string; submit?: boolean; reason: string; label?: string }
  | { type: 'scroll'; direction: 'up' | 'down' | 'top' | 'bottom'; amount?: number; reason: string }
  | { type: 'navigate'; url: string; reason: string }
  | { type: 'extract'; query?: string; reason: string }
  | { type: 'done'; summary: string; reason?: string };

export type AgentConfirmDecision = 'execute' | 'skip' | 'stop';

export type DomAgentPhase =
  | 'idle'
  | 'planning'
  | 'awaiting-confirmation'
  | 'executing'
  | 'stopped'
  | 'done'
  | 'error';

export interface PendingAgentAction {
  id: string;
  goal: string;
  action: DomAgentAction;
  targetElement?: IndexedDomElement;
  createdAt: number;
}

export interface AgentStepRecord {
  id: string;
  action: DomAgentAction;
  status: 'executed' | 'skipped' | 'stopped' | 'error';
  message?: string;
  timestamp: number;
}

export interface DomAgentState {
  phase: DomAgentPhase;
  goal: string;
  elementsCount: number;
  pendingAction: PendingAgentAction | null;
  history: AgentStepRecord[];
  summary?: string;
  error?: string;
}

export interface AgentPlanInput {
  goal: string;
  context: PageContext;
  elements: IndexedDomElement[];
  history: AgentStepRecord[];
  signal: AbortSignal;
}

export type AgentStepPlanner = (input: AgentPlanInput) => Promise<DomAgentAction>;

export interface ConfirmActionResult {
  decision: AgentConfirmDecision;
  executed: boolean;
  action?: DomAgentAction;
  message?: string;
  state: DomAgentState;
}

export interface DomAgentControllerOptions {
  tabs: ITabController;
  planStep?: AgentStepPlanner;
  onStateChange?: (state: DomAgentState) => void;
  maxSteps?: number;
}

export function requiresConfirmation(action: DomAgentAction): boolean {
  return action.type === 'click' || action.type === 'type' || action.type === 'navigate';
}

function validateSafeNavigateUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Некорректный URL для перехода: ${trimmed}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Запрещённый протокол навигации агента: ${parsed.protocol}`);
  }
  return parsed.toString();
}

export function extractJsonObjectFromText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Модель не вернула JSON-объект с действием агента');
  }
  return candidate.slice(start, end + 1);
}

export function parseAgentActionJson(rawText: string): DomAgentAction {
  const jsonText = extractJsonObjectFromText(rawText);
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const type = parsed.type;
  const reason = typeof parsed.reason === 'string' && parsed.reason.trim()
    ? parsed.reason.trim()
    : 'Следующий шаг для достижения цели';

  if (type === 'click') {
    const index = Number(parsed.index);
    if (!Number.isInteger(index) || index < 1) {
      throw new Error('Действие click требует положительный целочисленный index');
    }
    const label = typeof parsed.label === 'string' ? parsed.label.trim() : undefined;
    return { type: 'click', index, reason, ...(label ? { label } : {}) };
  }

  if (type === 'type') {
    const index = Number(parsed.index);
    if (!Number.isInteger(index) || index < 1) {
      throw new Error('Действие type требует положительный целочисленный index');
    }
    const text = typeof parsed.text === 'string' ? parsed.text : '';
    const submit = Boolean(parsed.submit);
    const label = typeof parsed.label === 'string' ? parsed.label.trim() : undefined;
    return { type: 'type', index, text, submit, reason, ...(label ? { label } : {}) };
  }

  if (type === 'scroll') {
    const dir = parsed.direction;
    const direction: 'up' | 'down' | 'top' | 'bottom' =
      dir === 'up' || dir === 'down' || dir === 'top' || dir === 'bottom' ? dir : 'down';
    const rawAmount = typeof parsed.amount === 'number' && Number.isFinite(parsed.amount)
      ? Math.max(100, Math.min(2000, Math.round(parsed.amount)))
      : undefined;
    return {
      type: 'scroll',
      direction,
      ...(rawAmount !== undefined ? { amount: rawAmount } : {}),
      reason,
    };
  }

  if (type === 'navigate') {
    if (typeof parsed.url !== 'string' || !parsed.url.trim()) {
      throw new Error('Действие navigate требует непустой url');
    }
    return { type: 'navigate', url: validateSafeNavigateUrl(parsed.url), reason };
  }

  if (type === 'extract') {
    const query = typeof parsed.query === 'string' && parsed.query.trim()
      ? parsed.query.trim()
      : undefined;
    return { type: 'extract', ...(query ? { query } : {}), reason };
  }

  if (type === 'done') {
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : reason;
    return { type: 'done', summary, reason };
  }

  throw new Error(`Неизвестный тип действия агента: ${String(type)}`);
}

export function buildAgentPlannerPrompt(input: AgentPlanInput): string {
  const elementsText = input.elements
    .slice(0, MAX_INDEXED_ELEMENTS)
    .map((el) => {
      const details: string[] = [];
      if (el.type) details.push(`type="${el.type}"`);
      if (el.role) details.push(`role="${el.role}"`);
      if (el.placeholder) details.push(`placeholder="${el.placeholder}"`);
      if (el.ariaLabel) details.push(`aria="${el.ariaLabel}"`);
      if (el.href) details.push(`href="${el.href.slice(0, 80)}"`);
      const label = el.text ? ` "${el.text.slice(0, 80)}"` : '';
      const attrStr = details.length > 0 ? ` (${details.join(', ')})` : '';
      return `[${el.index}] <${el.tag}>${label}${attrStr}`;
    })
    .join('\n');

  const historyText = input.history
    .slice(-8)
    .map((h, i) => `${i + 1}. ${h.action.type} [${h.status}] ${h.message ?? h.action.reason ?? ''}`)
    .join('\n');

  return [
    `Цель пользователя: ${input.goal}`,
    `Текущая страница: ${input.context.title} (${input.context.url})`,
    input.context.selectedText ? `Выделенный текст: ${input.context.selectedText.slice(0, 800)}` : '',
    `Интерактивные элементы:\n${elementsText || '(не найдены)'}`,
    `История шагов:\n${historyText || '(пока пусто)'}`,
    `Фрагмент текста страницы:\n${input.context.textContent.slice(0, 4000)}`,
    'Верни СТРОГО один JSON-объект без лишнего текста, одно из действий:',
    '- {"type":"click","index":1,"label":"...","reason":"..."}',
    '- {"type":"type","index":2,"text":"...","submit":false,"label":"...","reason":"..."}',
    '- {"type":"scroll","direction":"down","amount":500,"reason":"..."}',
    '- {"type":"navigate","url":"https://...","reason":"..."}',
    '- {"type":"extract","query":"...","reason":"..."}',
    '- {"type":"done","summary":"..."}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function extractPageContext(tabs: ITabController): Promise<PageContext> {
  const active = tabs.getActiveTab();
  const script = `(() => {
    const MAX_CHARS = ${MAX_PAGE_TEXT_CHARS};
    const selection = window.getSelection ? String(window.getSelection()).trim() : '';
    const root = document.body ? document.body.cloneNode(true) : null;
    let cleaned = '';
    if (root) {
      const noise = root.querySelectorAll('script, style, noscript, svg, template, iframe, [data-oasis-overlay="ai-agent"]');
      for (const node of noise) node.remove();
      const raw = (root.innerText || root.textContent || '').replace(/\\u00a0/g, ' ');
      cleaned = raw
        .split(/\\r?\\n/)
        .map((line) => line.replace(/\\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\\n');
    }
    const truncated = cleaned.length > MAX_CHARS;
    return {
      title: String(document.title || ''),
      url: String(location.href || ''),
      selectedText: selection.slice(0, 4000),
      textContent: truncated ? cleaned.slice(0, MAX_CHARS) : cleaned,
      truncated,
    };
  })()`;

  try {
    const result = await tabs.executeInActiveTab<Partial<PageContext>>(script);
    return {
      title: typeof result?.title === 'string' ? result.title : (active?.title ?? ''),
      url: typeof result?.url === 'string' ? result.url : (active?.url ?? ''),
      selectedText: typeof result?.selectedText === 'string' ? result.selectedText : '',
      textContent: typeof result?.textContent === 'string'
        ? result.textContent.slice(0, MAX_PAGE_TEXT_CHARS)
        : '',
      truncated: Boolean(result?.truncated),
    };
  } catch {
    return {
      title: active?.title ?? '',
      url: active?.url ?? '',
      selectedText: '',
      textContent: '',
      truncated: false,
    };
  }
}

export async function extractSelection(tabs: ITabController): Promise<SelectionContext> {
  const active = tabs.getActiveTab();
  const script = `(() => ({
    text: (window.getSelection ? String(window.getSelection()).trim() : '').slice(0, 4000),
    title: String(document.title || ''),
    url: String(location.href || ''),
  }))()`;

  try {
    const res = await tabs.executeInActiveTab<Partial<SelectionContext>>(script);
    return {
      text: typeof res?.text === 'string' ? res.text : '',
      title: typeof res?.title === 'string' ? res.title : (active?.title ?? ''),
      url: typeof res?.url === 'string' ? res.url : (active?.url ?? ''),
    };
  } catch {
    return {
      text: '',
      title: active?.title ?? '',
      url: active?.url ?? '',
    };
  }
}

export async function clearAgentOverlay(tabs: ITabController): Promise<void> {
  const script = `(() => {
    const overlays = document.querySelectorAll('[${AI_AGENT_OVERLAY_ATTR}]');
    for (const el of overlays) el.remove();
    const marked = document.querySelectorAll('[${AI_AGENT_INDEX_ATTR}]');
    for (const el of marked) el.removeAttribute('${AI_AGENT_INDEX_ATTR}');
    return { removedOverlays: overlays.length, removedMarks: marked.length };
  })()`;

  try {
    await tabs.executeInActiveTab(script);
  } catch {
    // Active tab may be empty, closed, or on an internal page.
  }
}

export async function indexInteractiveElements(
  tabs: ITabController,
): Promise<IndexedDomElement[]> {
  const script = `(() => {
    const MAX_ELEMENTS = ${MAX_INDEXED_ELEMENTS};
    const oldOverlays = document.querySelectorAll('[${AI_AGENT_OVERLAY_ATTR}]');
    for (const el of oldOverlays) el.remove();
    const oldMarked = document.querySelectorAll('[${AI_AGENT_INDEX_ATTR}]');
    for (const el of oldMarked) el.removeAttribute('${AI_AGENT_INDEX_ATTR}');

    const selector = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'textarea',
      'select',
      '[role="button"]',
      '[role="link"]',
      '[contenteditable="true"]'
    ].join(',');

    const candidates = Array.from(document.querySelectorAll(selector));
    const items = [];
    const overlayRoot = document.createElement('div');
    overlayRoot.setAttribute('data-oasis-overlay', 'ai-agent');
    overlayRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483640;';

    let idx = 1;
    for (const el of candidates) {
      if (idx > MAX_ELEMENTS) break;
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest('[data-oasis-overlay="ai-agent"]')) continue;
      if (el.hasAttribute('disabled')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) continue;
      if (rect.bottom < -40 || rect.top > window.innerHeight + 400) continue;

      el.setAttribute('${AI_AGENT_INDEX_ATTR}', String(idx));

      const box = document.createElement('div');
      box.style.cssText =
        'position:fixed;' +
        'left:' + Math.max(0, rect.left) + 'px;' +
        'top:' + Math.max(0, rect.top) + 'px;' +
        'width:' + rect.width + 'px;' +
        'height:' + rect.height + 'px;' +
        'border:1.5px solid rgba(68,114,92,0.72);' +
        'border-radius:6px;' +
        'background:rgba(68,114,92,0.08);' +
        'box-sizing:border-box;' +
        'pointer-events:none;';

      const badge = document.createElement('span');
      badge.textContent = String(idx);
      badge.style.cssText =
        'position:absolute;' +
        'left:-1px;' +
        'top:-14px;' +
        'min-width:16px;' +
        'height:15px;' +
        'padding:0 4px;' +
        'border-radius:4px;' +
        'background:#44725c;' +
        'color:#f6faf7;' +
        'font:600 10px/15px system-ui,sans-serif;' +
        'text-align:center;';
      box.appendChild(badge);
      overlayRoot.appendChild(box);

      const text = (el.innerText || el.textContent || el.getAttribute('value') || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
      const item = {
        index: idx,
        tag: el.tagName.toLowerCase(),
        text,
      };
      const typeAttr = el.getAttribute('type');
      if (typeAttr) item.type = typeAttr;
      const roleAttr = el.getAttribute('role');
      if (roleAttr) item.role = roleAttr;
      const placeholder = el.getAttribute('placeholder');
      if (placeholder) item.placeholder = placeholder;
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel) item.ariaLabel = ariaLabel;
      const nameAttr = el.getAttribute('name');
      if (nameAttr) item.name = nameAttr;
      const hrefAttr = el.getAttribute('href');
      if (hrefAttr) item.href = hrefAttr;

      items.push(item);
      idx += 1;
    }

    if (items.length > 0 && document.body) {
      document.body.appendChild(overlayRoot);
    }
    return items;
  })()`;

  try {
    const result = await tabs.executeInActiveTab<IndexedDomElement[]>(script);
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

function buildClickScript(index: number): string {
  return `(() => {
    /* oasis-agent-action:click */
    const el = document.querySelector('[${AI_AGENT_INDEX_ATTR}="' + ${JSON.stringify(String(index))} + '"]');
    if (!el || !(el instanceof HTMLElement)) {
      return { ok: false, error: 'Элемент [' + ${index} + '] не найден на странице' };
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus();
    el.click();
    return { ok: true, tag: el.tagName.toLowerCase() };
  })()`;
}

function buildTypeScript(index: number, text: string, submit: boolean): string {
  return `(() => {
    /* oasis-agent-action:type */
    const el = document.querySelector('[${AI_AGENT_INDEX_ATTR}="' + ${JSON.stringify(String(index))} + '"]');
    if (!el || !(el instanceof HTMLElement)) {
      return { ok: false, error: 'Поле [' + ${index} + '] не найдено на странице' };
    }
    const nextValue = ${JSON.stringify(text)};
    const shouldSubmit = ${JSON.stringify(submit)};
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus();
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.value = nextValue;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.isContentEditable) {
      el.textContent = nextValue;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      return { ok: false, error: 'Элемент [' + ${index} + '] не поддерживает ввод текста' };
    }
    if (shouldSubmit) {
      const form = el.closest('form');
      if (form && typeof form.requestSubmit === 'function') {
        form.requestSubmit();
      } else if (form) {
        form.submit();
      } else {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      }
    }
    return { ok: true, typedLength: nextValue.length, submitted: shouldSubmit };
  })()`;
}

function buildScrollScript(direction: 'up' | 'down' | 'top' | 'bottom', amount: number): string {
  return `(() => {
    /* oasis-agent-action:scroll */
    const dir = ${JSON.stringify(direction)};
    const amt = ${JSON.stringify(amount)};
    if (dir === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
    else if (dir === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    else if (dir === 'up') window.scrollBy({ top: -amt, behavior: 'smooth' });
    else window.scrollBy({ top: amt, behavior: 'smooth' });
    return { ok: true, scrollY: window.scrollY };
  })()`;
}

export class DomAgentController {
  private readonly tabs: ITabController;
  private readonly planStep: AgentStepPlanner | null;
  private readonly onStateChange: ((state: DomAgentState) => void) | null;
  private readonly maxSteps: number;

  private phase: DomAgentPhase = 'idle';
  private goal = '';
  private elements: IndexedDomElement[] = [];
  private pendingAction: PendingAgentAction | null = null;
  private history: AgentStepRecord[] = [];
  private summary: string | undefined;
  private error: string | undefined;
  private abortController: AbortController | null = null;
  private actionSeq = 0;

  constructor(options: DomAgentControllerOptions) {
    this.tabs = options.tabs;
    this.planStep = options.planStep ?? null;
    this.onStateChange = options.onStateChange ?? null;
    this.maxSteps = options.maxSteps ?? 10;
  }

  getState(): DomAgentState {
    return {
      phase: this.phase,
      goal: this.goal,
      elementsCount: this.elements.length,
      pendingAction: this.pendingAction ? { ...this.pendingAction } : null,
      history: this.history.slice(),
      ...(this.summary !== undefined ? { summary: this.summary } : {}),
      ...(this.error !== undefined ? { error: this.error } : {}),
    };
  }

  private emitState(): void {
    this.onStateChange?.(this.getState());
  }

  private nextId(): string {
    this.actionSeq += 1;
    return `agent-step-${this.actionSeq}-${Date.now()}`;
  }

  private abortCurrentRun(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  /**
   * Queues a single proposed action behind the hard confirmation gate.
   * For `click`, `type`, `navigate`, nothing executes until `confirmPendingAction('execute')`.
   */
  proposeAction(action: DomAgentAction, goal?: string): PendingAgentAction | null {
    if (goal !== undefined) {
      this.goal = goal;
    }
    this.error = undefined;

    if (action.type === 'done') {
      this.pendingAction = null;
      this.summary = action.summary;
      this.phase = 'done';
      this.history.push({
        id: this.nextId(),
        action,
        status: 'executed',
        message: action.summary,
        timestamp: Date.now(),
      });
      this.emitState();
      return null;
    }

    const targetElement =
      (action.type === 'click' || action.type === 'type')
        ? this.elements.find((el) => el.index === action.index)
        : undefined;

    const pending: PendingAgentAction = {
      id: this.nextId(),
      goal: this.goal,
      action,
      ...(targetElement ? { targetElement } : {}),
      createdAt: Date.now(),
    };

    this.pendingAction = pending;
    this.phase = 'awaiting-confirmation';
    this.emitState();
    return pending;
  }

  async startGoal(goal: string, plannerOverride?: AgentStepPlanner): Promise<DomAgentState> {
    const cleanGoal = goal.trim();
    if (!cleanGoal) {
      throw new Error('Введите цель для браузерного агента');
    }

    const planner = plannerOverride ?? this.planStep;
    if (!planner) {
      throw new Error('Планировщик шагов агента не настроен');
    }

    this.abortCurrentRun();
    const controller = new AbortController();
    this.abortController = controller;

    this.goal = cleanGoal;
    this.history = [];
    this.pendingAction = null;
    this.summary = undefined;
    this.error = undefined;
    this.phase = 'planning';
    this.emitState();

    return this.planNextStep(planner, controller);
  }

  async continueGoal(plannerOverride?: AgentStepPlanner): Promise<DomAgentState> {
    if (this.phase === 'stopped' || this.phase === 'done' || this.pendingAction) {
      return this.getState();
    }
    if (this.history.length >= this.maxSteps) {
      this.summary = `Достигнут лимит шагов (${this.maxSteps}).`;
      this.phase = 'done';
      this.emitState();
      return this.getState();
    }
    const planner = plannerOverride ?? this.planStep;
    if (!planner || !this.goal) {
      return this.getState();
    }

    this.abortCurrentRun();
    const controller = new AbortController();
    this.abortController = controller;
    this.phase = 'planning';
    this.emitState();

    return this.planNextStep(planner, controller);
  }

  private async planNextStep(
    planner: AgentStepPlanner,
    controller: AbortController,
  ): Promise<DomAgentState> {
    try {
      const [context, elements] = await Promise.all([
        extractPageContext(this.tabs),
        indexInteractiveElements(this.tabs),
      ]);
      if (controller.signal.aborted) {
        return this.getState();
      }
      this.elements = elements;

      const action = await planner({
        goal: this.goal,
        context,
        elements,
        history: this.history.slice(),
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return this.getState();
      }

      if (requiresConfirmation(action)) {
        // HARD CONFIRMATION GATE: never auto-execute click / type / navigate!
        this.proposeAction(action);
        return this.getState();
      }

      if (action.type === 'done') {
        this.proposeAction(action);
        await clearAgentOverlay(this.tabs);
        return this.getState();
      }

      // Safe read/view actions: extract & scroll
      this.phase = 'executing';
      this.emitState();
      const msg = await this.executeSafeOrConfirmedAction(action, false);
      this.history.push({
        id: this.nextId(),
        action,
        status: 'executed',
        message: msg,
        timestamp: Date.now(),
      });
      this.phase = 'idle';
      this.emitState();
      return this.getState();
    } catch (err) {
      if (controller.signal.aborted) {
        return this.getState();
      }
      this.error = err instanceof Error ? err.message : String(err);
      this.phase = 'error';
      this.emitState();
      return this.getState();
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private async executeSafeOrConfirmedAction(
    action: DomAgentAction,
    userConfirmed: boolean,
  ): Promise<string> {
    if (requiresConfirmation(action) && !userConfirmed) {
      throw new Error(`Действие ${action.type} заблокировано без явного подтверждения пользователя`);
    }

    if (action.type === 'click') {
      const res = await this.tabs.executeInActiveTab<{ ok?: boolean; error?: string; tag?: string }>(
        buildClickScript(action.index),
      );
      if (res && res.ok === false) {
        throw new Error(res.error ?? `Не удалось кликнуть элемент [${action.index}]`);
      }
      return `Клик по [${action.index}]${res?.tag ? ` <${res.tag}>` : ''}`;
    }

    if (action.type === 'type') {
      const res = await this.tabs.executeInActiveTab<{
        ok?: boolean;
        error?: string;
        typedLength?: number;
        submitted?: boolean;
      }>(buildTypeScript(action.index, action.text, Boolean(action.submit)));
      if (res && res.ok === false) {
        throw new Error(res.error ?? `Не удалось ввести текст в [${action.index}]`);
      }
      return `Введён текст (${action.text.length} симв.) в [${action.index}]${action.submit ? ' с отправкой' : ''}`;
    }

    if (action.type === 'navigate') {
      const safeUrl = validateSafeNavigateUrl(action.url);
      this.tabs.navigateActive(safeUrl);
      return `Переход на ${safeUrl}`;
    }

    if (action.type === 'scroll') {
      const amount = action.amount ?? 500;
      await this.tabs.executeInActiveTab(buildScrollScript(action.direction, amount));
      return `Прокрутка: ${action.direction}`;
    }

    if (action.type === 'extract') {
      const ctx = await extractPageContext(this.tabs);
      const snippet = ctx.textContent.slice(0, 600);
      return `Извлечено ${ctx.textContent.length} симв.${snippet ? `: ${snippet.slice(0, 120)}…` : ''}`;
    }

    return action.summary;
  }

  /**
   * Hard confirmation gate resolver.
   * Clears `pendingAction` BEFORE running so repeated calls cannot double-execute.
   */
  async confirmPendingAction(
    decision: AgentConfirmDecision,
    actionId?: string,
  ): Promise<ConfirmActionResult> {
    const pending = this.pendingAction;
    if (!pending) {
      return {
        decision,
        executed: false,
        message: 'Нет ожидающего действия для подтверждения',
        state: this.getState(),
      };
    }

    if (actionId && pending.id !== actionId) {
      return {
        decision,
        executed: false,
        message: 'Идентификатор действия устарел или не совпадает',
        state: this.getState(),
      };
    }

    // Atomically clear pendingAction before any await to guarantee single-shot execution.
    this.pendingAction = null;
    const action = pending.action;

    if (decision === 'stop') {
      this.abortCurrentRun();
      this.history.push({
        id: pending.id,
        action,
        status: 'stopped',
        message: 'Остановлено пользователем',
        timestamp: Date.now(),
      });
      this.phase = 'stopped';
      await clearAgentOverlay(this.tabs);
      this.emitState();
      return {
        decision,
        executed: false,
        action,
        message: 'Остановлено пользователем',
        state: this.getState(),
      };
    }

    if (decision === 'skip') {
      this.history.push({
        id: pending.id,
        action,
        status: 'skipped',
        message: 'Пропущено пользователем',
        timestamp: Date.now(),
      });
      this.phase = 'idle';
      this.emitState();
      return {
        decision,
        executed: false,
        action,
        message: 'Пропущено пользователем',
        state: this.getState(),
      };
    }

    // decision === 'execute'
    this.phase = 'executing';
    this.error = undefined;
    this.emitState();

    try {
      const message = await this.executeSafeOrConfirmedAction(action, true);
      this.history.push({
        id: pending.id,
        action,
        status: 'executed',
        message,
        timestamp: Date.now(),
      });
      this.phase = 'idle';
      this.emitState();
      return {
        decision,
        executed: true,
        action,
        message,
        state: this.getState(),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.history.push({
        id: pending.id,
        action,
        status: 'error',
        message,
        timestamp: Date.now(),
      });
      this.error = message;
      this.phase = 'error';
      this.emitState();
      return {
        decision,
        executed: false,
        action,
        message,
        state: this.getState(),
      };
    }
  }

  async stop(): Promise<DomAgentState> {
    this.abortCurrentRun();
    this.pendingAction = null;
    this.elements = [];
    this.phase = 'stopped';
    await clearAgentOverlay(this.tabs);
    this.emitState();
    return this.getState();
  }
}
