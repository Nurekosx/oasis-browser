export interface TranslatorMountOptions {
  targetLang?: string;
  minImageWidth?: number;
  minImageHeight?: number;
  defaultOriginalVolume?: number;
  defaultDubVolume?: number;
}

export interface PageTranslationEntry {
  id: number;
  text: string;
}

export interface ImageOverlayBlock {
  text: string;
  translatedText: string;
  confidence?: number;
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface ImageOverlayScriptPayload {
  imageUrl: string;
  blocks: ImageOverlayBlock[];
  imageWidth?: number;
  imageHeight?: number;
}

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
  translatedText?: string;
}

export interface AttachVotAudioScriptPayload {
  videoUrl: string;
  audioUrl: string;
  originalVolume?: number;
  dubVolume?: number;
  showSubtitles?: boolean;
  subtitleCues?: SubtitleCue[];
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const SHADOW_CSS = `
:host {
  all: initial;
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  z-index: 2147483646;
  pointer-events: none;
  font-family: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif;
}
.oasis-tr-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
}
.oasis-tr-btn {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(68, 114, 92, 0.32);
  background: rgba(244, 248, 243, 0.96);
  color: #1f2e26;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 6px 20px rgba(24, 38, 30, 0.18);
  backdrop-filter: blur(8px);
  transition: transform 120ms ease, background 120ms ease;
}
.oasis-tr-btn:hover {
  background: #e4eee3;
  transform: translateY(-1px);
}
.oasis-tr-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #44725c;
  color: #f6faf7;
  font-size: 10px;
  font-weight: 700;
}
.oasis-tr-card {
  position: fixed;
  pointer-events: auto;
  width: 300px;
  max-width: calc(100vw - 24px);
  border-radius: 14px;
  border: 1px solid rgba(68, 114, 92, 0.25);
  background: rgba(247, 251, 246, 0.98);
  color: #1f2e26;
  box-shadow: 0 14px 36px rgba(24, 38, 30, 0.22);
  backdrop-filter: blur(12px);
  overflow: hidden;
}
.oasis-tr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid rgba(58, 86, 68, 0.12);
  font-size: 11px;
  font-weight: 600;
  color: #44725c;
}
.oasis-tr-card-body {
  padding: 10px;
  font-size: 12.5px;
  line-height: 1.45;
  max-height: 180px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.oasis-tr-card-orig {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(58, 86, 68, 0.16);
  font-size: 11px;
  color: #506659;
}
.oasis-tr-icon-btn {
  border: none;
  background: transparent;
  color: #506659;
  cursor: pointer;
  font-size: 12px;
  padding: 2px 5px;
  border-radius: 6px;
}
.oasis-tr-icon-btn:hover {
  background: rgba(68, 114, 92, 0.14);
  color: #1f2e26;
}
.oasis-tr-pill {
  position: fixed;
  top: 12px;
  right: 12px;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid rgba(68, 114, 92, 0.28);
  background: rgba(244, 248, 243, 0.96);
  color: #1f2e26;
  font-size: 12px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(24, 38, 30, 0.16);
}
.oasis-tr-pill button {
  border: none;
  border-radius: 999px;
  padding: 3px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  background: #44725c;
  color: #f6faf7;
}
.oasis-tr-pill button.secondary {
  background: rgba(68, 114, 92, 0.12);
  color: #1f2e26;
}
.oasis-tr-img-overlay {
  position: fixed;
  pointer-events: none;
  overflow: hidden;
  border-radius: 4px;
}
.oasis-tr-img-toolbar {
  position: absolute;
  top: 6px;
  right: 6px;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 999px;
  background: rgba(25, 38, 31, 0.84);
  color: #f2f7f3;
  font-size: 11px;
}
.oasis-tr-img-toolbar button {
  border: none;
  background: rgba(255, 255, 255, 0.16);
  color: #f2f7f3;
  border-radius: 999px;
  padding: 2px 7px;
  font-size: 10.5px;
  cursor: pointer;
}
.oasis-tr-img-toolbar button:hover {
  background: rgba(122, 177, 138, 0.55);
}
.oasis-tr-img-block {
  position: absolute;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2px 4px;
  border-radius: 4px;
  background: rgba(248, 251, 247, 0.94);
  color: #18231c;
  border: 1px solid rgba(68, 114, 92, 0.28);
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
  overflow: auto;
  word-break: break-word;
  box-sizing: border-box;
}
.oasis-tr-subtitles {
  position: fixed;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 6px 12px;
  border-radius: 10px;
  background: rgba(15, 23, 28, 0.82);
  color: #f5f9f6;
  font-size: 14px;
  line-height: 1.35;
  text-align: center;
  max-width: 80vw;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
}
.oasis-tr-subtitles-orig {
  font-size: 11.5px;
  opacity: 0.78;
}
.oasis-tr-hidden {
  display: none !important;
}
`;

/**
 * Mounts the isolated Shadow DOM translator overlay inside a web tab.
 * Safe to invoke repeatedly: any previous instance is cleanly disposed first.
 */
export function buildTranslatorMountScript(options: TranslatorMountOptions = {}): string {
  const optsJson = safeJsonForScript({
    targetLang: options.targetLang ?? 'ru',
    minImageWidth: options.minImageWidth ?? 120,
    minImageHeight: options.minImageHeight ?? 80,
    defaultOriginalVolume: options.defaultOriginalVolume ?? 0.15,
    defaultDubVolume: options.defaultDubVolume ?? 1,
  });
  const cssJson = safeJsonForScript(SHADOW_CSS);

  return `(() => {
  const OVERLAY_ATTR = 'data-oasis-overlay';
  const OVERLAY_VAL = 'translator';
  const GLOBAL_KEY = '__oasisTranslator';
  const ACTIONS_KEY = '__oasisTranslatorActions';
  const OPTS = ${optsJson};
  const CSS = ${cssJson};

  if (window[GLOBAL_KEY] && typeof window[GLOBAL_KEY].dispose === 'function') {
    try { window[GLOBAL_KEY].dispose(); } catch {}
  }
  document.querySelectorAll('[' + OVERLAY_ATTR + '="' + OVERLAY_VAL + '"]').forEach((el) => el.remove());

  const host = document.createElement('div');
  host.setAttribute(OVERLAY_ATTR, OVERLAY_VAL);
  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = CSS;
  shadow.appendChild(styleEl);

  const layer = document.createElement('div');
  layer.className = 'oasis-tr-layer';
  shadow.appendChild(layer);

  const makeEl = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
  };

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  // Action queue for Main-process IPC coordination (zero privileged API exposed).
  const pushAction = (type, detail) => {
    const item = { type, detail, ts: Date.now() };
    const queue = Array.isArray(window[ACTIONS_KEY]) ? window[ACTIONS_KEY] : [];
    queue.push(item);
    if (queue.length > 20) queue.shift();
    window[ACTIONS_KEY] = queue;
    try {
      window.dispatchEvent(new CustomEvent('oasis-translator:action', { detail: item }));
    } catch {}
  };

  // --- State ---
  const originalTexts = new WeakMap();
  const translatedTexts = new WeakMap();
  const trackedNodes = new Set();
  const collectedById = new Map();
  let nextNodeId = 1;
  let pageShowingTranslated = false;

  const videoOriginalVolumes = new WeakMap();
  const imageOverlays = new Map();
  let hoveredImg = null;
  let hoveredVideo = null;
  let selectionText = '';
  let selectionRect = null;
  let selectionTimer = null;
  let disposed = false;

  let activeAudioEl = null;
  let activeVideoEl = null;
  let activeVideoCleanup = null;
  let activeSubtitleCues = [];
  let showSubtitles = true;
  let currentOriginalVolume = clamp(OPTS.defaultOriginalVolume, 0, 1);
  let currentDubVolume = clamp(OPTS.defaultDubVolume, 0, 1);

  // --- Selection popup & card ---
  const selBtn = makeEl('button', 'oasis-tr-btn oasis-tr-hidden');
  selBtn.type = 'button';
  selBtn.appendChild(makeEl('span', 'oasis-tr-glyph', '文'));
  selBtn.appendChild(makeEl('span', '', 'Перевести'));
  layer.appendChild(selBtn);

  const selCard = makeEl('div', 'oasis-tr-card oasis-tr-hidden');
  const selCardHead = makeEl('div', 'oasis-tr-card-head');
  const selCardTitle = makeEl('span', '', 'Оазис · Перевод');
  const selCardClose = makeEl('button', 'oasis-tr-icon-btn', '×');
  selCardClose.type = 'button';
  selCardHead.appendChild(selCardTitle);
  selCardHead.appendChild(selCardClose);
  const selCardBody = makeEl('div', 'oasis-tr-card-body');
  const selCardTranslated = makeEl('div', '');
  const selCardOrig = makeEl('div', 'oasis-tr-card-orig');
  selCardBody.appendChild(selCardTranslated);
  selCardBody.appendChild(selCardOrig);
  selCard.appendChild(selCardHead);
  selCard.appendChild(selCardBody);
  layer.appendChild(selCard);

  // --- Page translation status pill ---
  const pagePill = makeEl('div', 'oasis-tr-pill oasis-tr-hidden');
  const pagePillLabel = makeEl('span', '', 'Переведено');
  const pageToggleBtn = makeEl('button', '', 'Оригинал');
  pageToggleBtn.type = 'button';
  const pageCloseBtn = makeEl('button', 'secondary', '×');
  pageCloseBtn.type = 'button';
  pagePill.appendChild(pagePillLabel);
  pagePill.appendChild(pageToggleBtn);
  pagePill.appendChild(pageCloseBtn);
  layer.appendChild(pagePill);

  // --- Image hover button ---
  const imgBtn = makeEl('button', 'oasis-tr-btn oasis-tr-hidden');
  imgBtn.type = 'button';
  imgBtn.appendChild(makeEl('span', 'oasis-tr-glyph', '文'));
  imgBtn.appendChild(makeEl('span', '', 'Перевести картинку'));
  layer.appendChild(imgBtn);

  // --- Video VOT hover button ---
  const videoBtn = makeEl('button', 'oasis-tr-btn oasis-tr-hidden');
  videoBtn.type = 'button';
  videoBtn.appendChild(makeEl('span', 'oasis-tr-glyph', '♫'));
  videoBtn.appendChild(makeEl('span', '', 'Озвучка (VOT)'));
  layer.appendChild(videoBtn);

  // --- Subtitle bar ---
  const subBox = makeEl('div', 'oasis-tr-subtitles oasis-tr-hidden');
  const subMain = makeEl('div', '');
  const subOrig = makeEl('div', 'oasis-tr-subtitles-orig');
  subBox.appendChild(subMain);
  subBox.appendChild(subOrig);
  layer.appendChild(subBox);

  const showSelectionCard = (orig, translated, meta) => {
    selBtn.classList.add('oasis-tr-hidden');
    selCardTitle.textContent = meta ? 'Оазис · ' + meta : 'Оазис · Перевод';
    selCardTranslated.textContent = translated;
    selCardOrig.textContent = orig;
    const rect = selectionRect || { left: 24, bottom: 24, top: 24 };
    selCard.style.left = clamp(rect.left, 12, window.innerWidth - 316) + 'px';
    const topPos = rect.bottom + 8 + 180 > window.innerHeight ? Math.max(12, rect.top - 140) : rect.bottom + 8;
    selCard.style.top = clamp(topPos, 12, window.innerHeight - 100) + 'px';
    selCard.classList.remove('oasis-tr-hidden');
  };

  selCardClose.addEventListener('click', () => selCard.classList.add('oasis-tr-hidden'));

  selBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (!selectionText) return;
    pushAction('translate-selection', { text: selectionText, targetLang: OPTS.targetLang });
    showSelectionCard(selectionText, 'Запрос перевода отправлен в Оазис…', 'Перевод');
  });

  imgBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (!hoveredImg) return;
    const url = hoveredImg.currentSrc || hoveredImg.src || '';
    if (!url) return;
    pushAction('ocr-image', { imageUrl: url, targetLang: OPTS.targetLang });
  });

  videoBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    pushAction('toggle-video', { videoUrl: location.href, responseLang: OPTS.targetLang });
  });

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE', 'SVG', 'CANVAS']);

  const isSkippableNode = (node) => {
    if (!node || !node.parentElement) return true;
    let el = node.parentElement;
    while (el) {
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (el.isContentEditable) return true;
      if (el.hasAttribute && el.hasAttribute(OVERLAY_ATTR)) return true;
      el = el.parentElement;
    }
    return false;
  };

  const collectTextNodes = (maxNodes = 400) => {
    collectedById.clear();
    nextNodeId = 1;
    const items = [];
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current && items.length < maxNodes) {
      const value = current.nodeValue || '';
      const trimmed = value.trim();
      if (trimmed.length >= 2 && /[\\p{L}]/u.test(trimmed) && !isSkippableNode(current)) {
        const id = nextNodeId;
        nextNodeId += 1;
        collectedById.set(id, current);
        if (!originalTexts.has(current)) {
          originalTexts.set(current, value);
        }
        items.push({ id, text: value });
      }
      current = walker.nextNode();
    }
    return items;
  };

  const updatePagePill = () => {
    if (trackedNodes.size === 0) {
      pagePill.classList.add('oasis-tr-hidden');
      return;
    }
    pagePillLabel.textContent = pageShowingTranslated ? 'Страница переведена' : 'Оригинал';
    pageToggleBtn.textContent = pageShowingTranslated ? 'Оригинал' : 'Перевод';
    pagePill.classList.remove('oasis-tr-hidden');
  };

  const revertPage = () => {
    for (const node of trackedNodes) {
      if (originalTexts.has(node)) {
        node.nodeValue = originalTexts.get(node);
      }
    }
    pageShowingTranslated = false;
    updatePagePill();
  };

  const showTranslatedPage = () => {
    for (const node of trackedNodes) {
      if (translatedTexts.has(node)) {
        node.nodeValue = translatedTexts.get(node);
      }
    }
    pageShowingTranslated = true;
    updatePagePill();
  };

  pageToggleBtn.addEventListener('click', () => {
    if (pageShowingTranslated) {
      revertPage();
    } else {
      showTranslatedPage();
    }
  });
  pageCloseBtn.addEventListener('click', () => {
    revertPage();
    trackedNodes.clear();
    updatePagePill();
  });

  const applyTranslations = (entries) => {
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (!entry || typeof entry.text !== 'string') continue;
        const node = collectedById.get(entry.id);
        if (!node) continue;
        if (!originalTexts.has(node)) {
          originalTexts.set(node, node.nodeValue || '');
        }
        translatedTexts.set(node, entry.text);
        node.nodeValue = entry.text;
        trackedNodes.add(node);
      }
    } else if (entries && typeof entries === 'object') {
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
      let current = walker.nextNode();
      while (current) {
        if (!isSkippableNode(current)) {
          const val = current.nodeValue || '';
          const trimmed = val.trim();
          const mapped = Object.prototype.hasOwnProperty.call(entries, val)
            ? entries[val]
            : (Object.prototype.hasOwnProperty.call(entries, trimmed) ? entries[trimmed] : null);
          if (typeof mapped === 'string') {
            if (!originalTexts.has(current)) {
              originalTexts.set(current, val);
            }
            const lead = (val.match(/^\\s*/) || [''])[0];
            const trail = (val.match(/\\s*$/) || [''])[0];
            const nextVal = Object.prototype.hasOwnProperty.call(entries, val)
              ? mapped
              : lead + mapped.trim() + trail;
            translatedTexts.set(current, nextVal);
            current.nodeValue = nextVal;
            trackedNodes.add(current);
          }
        }
        current = walker.nextNode();
      }
    }
    pageShowingTranslated = trackedNodes.size > 0;
    updatePagePill();
    return { count: trackedNodes.size };
  };

  // --- Image overlay rendering ---
  const positionImageOverlay = (record) => {
    const rect = record.img.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) {
      record.container.classList.add('oasis-tr-hidden');
      return;
    }
    record.container.classList.remove('oasis-tr-hidden');
    record.container.style.left = rect.left + 'px';
    record.container.style.top = rect.top + 'px';
    record.container.style.width = rect.width + 'px';
    record.container.style.height = rect.height + 'px';
    for (const item of record.blockEls) {
      const b = item.box;
      const pxH = Math.max(12, b.height * rect.height);
      item.el.style.left = (b.x * 100).toFixed(2) + '%';
      item.el.style.top = (b.y * 100).toFixed(2) + '%';
      item.el.style.width = (b.width * 100).toFixed(2) + '%';
      item.el.style.height = (b.height * 100).toFixed(2) + '%';
      item.el.style.fontSize = clamp(Math.round(pxH * 0.42), 9, 18) + 'px';
    }
  };

  const findImageByUrl = (targetUrl) => {
    const imgs = Array.from(document.querySelectorAll('img'));
    const exact = imgs.find((im) => im.currentSrc === targetUrl || im.src === targetUrl);
    if (exact) return exact;
    return imgs.find((im) => {
      const cur = im.currentSrc || im.src || '';
      return cur && (cur.includes(targetUrl) || targetUrl.includes(cur));
    }) || null;
  };

  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
        for (const rec of imageOverlays.values()) positionImageOverlay(rec);
        positionHoverButtons();
      })
    : null;

  const showImageOverlay = (payload) => {
    const img = findImageByUrl(payload.imageUrl);
    if (!img) return { rendered: false };
    const prev = imageOverlays.get(img);
    if (prev) {
      prev.container.remove();
      if (resizeObserver) resizeObserver.unobserve(img);
      imageOverlays.delete(img);
    }

    const container = makeEl('div', 'oasis-tr-img-overlay');
    let showingTranslated = true;
    const blockEls = [];

    for (const block of (payload.blocks || [])) {
      if (!block || !block.box) continue;
      const el = makeEl('div', 'oasis-tr-img-block', block.translatedText || block.text || '');
      el.title = block.text || '';
      container.appendChild(el);
      blockEls.push({ el, box: block.box });
    }

    const toolbar = makeEl('div', 'oasis-tr-img-toolbar');
    const toggleBtn = makeEl('button', '', 'Оригинал');
    toggleBtn.type = 'button';
    const closeBtn = makeEl('button', '', '×');
    closeBtn.type = 'button';
    toggleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      showingTranslated = !showingTranslated;
      toggleBtn.textContent = showingTranslated ? 'Оригинал' : 'Перевод';
      for (const item of blockEls) {
        item.el.classList.toggle('oasis-tr-hidden', !showingTranslated);
      }
    });
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      container.remove();
      if (resizeObserver) resizeObserver.unobserve(img);
      imageOverlays.delete(img);
    });
    toolbar.appendChild(toggleBtn);
    toolbar.appendChild(closeBtn);
    container.appendChild(toolbar);

    layer.appendChild(container);
    const record = { img, container, blockEls };
    imageOverlays.set(img, record);
    if (resizeObserver) resizeObserver.observe(img);
    positionImageOverlay(record);
    return { rendered: true, blocks: blockEls.length };
  };

  // --- Hover positioning ---
  const positionHoverButtons = () => {
    if (hoveredImg && hoveredImg.isConnected) {
      const r = hoveredImg.getBoundingClientRect();
      if (r.width >= OPTS.minImageWidth && r.height >= OPTS.minImageHeight) {
        imgBtn.style.left = clamp(r.right - 156, 8, window.innerWidth - 164) + 'px';
        imgBtn.style.top = clamp(r.top + 8, 8, window.innerHeight - 36) + 'px';
        imgBtn.classList.remove('oasis-tr-hidden');
      } else {
        imgBtn.classList.add('oasis-tr-hidden');
      }
    } else {
      imgBtn.classList.add('oasis-tr-hidden');
    }

    if (hoveredVideo && hoveredVideo.isConnected) {
      const rv = hoveredVideo.getBoundingClientRect();
      if (rv.width >= 200 && rv.height >= 120) {
        videoBtn.style.left = clamp(rv.right - 134, 8, window.innerWidth - 142) + 'px';
        videoBtn.style.top = clamp(rv.top + 10, 8, window.innerHeight - 36) + 'px';
        videoBtn.classList.remove('oasis-tr-hidden');
      } else {
        videoBtn.classList.add('oasis-tr-hidden');
      }
    } else {
      videoBtn.classList.add('oasis-tr-hidden');
    }
  };

  const pickPrimaryVideo = () => {
    const videos = Array.from(document.querySelectorAll('video'));
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea && r.width >= 160 && r.height >= 90) {
        best = v;
        bestArea = area;
      }
    }
    return best || videos[0] || null;
  };

  const updateSubtitles = () => {
    if (!showSubtitles || !activeVideoEl || activeSubtitleCues.length === 0) {
      subBox.classList.add('oasis-tr-hidden');
      return;
    }
    const t = activeVideoEl.currentTime;
    const cue = activeSubtitleCues.find((c) => t >= c.startSec && t <= c.endSec);
    if (!cue) {
      subBox.classList.add('oasis-tr-hidden');
      return;
    }
    const r = activeVideoEl.getBoundingClientRect();
    subMain.textContent = cue.translatedText || cue.text;
    subOrig.textContent = cue.translatedText ? cue.text : '';
    subOrig.classList.toggle('oasis-tr-hidden', !cue.translatedText);
    subBox.style.left = Math.max(16, r.left + r.width / 2) + 'px';
    subBox.style.transform = 'translateX(-50%)';
    subBox.style.top = clamp(r.bottom - 76, 16, window.innerHeight - 88) + 'px';
    subBox.classList.remove('oasis-tr-hidden');
  };

  const detachVotAudio = () => {
    if (activeVideoCleanup) {
      activeVideoCleanup();
      activeVideoCleanup = null;
    }
    if (activeVideoEl && videoOriginalVolumes.has(activeVideoEl)) {
      try {
        activeVideoEl.volume = videoOriginalVolumes.get(activeVideoEl);
      } catch {}
    }
    if (activeAudioEl) {
      try {
        activeAudioEl.pause();
        activeAudioEl.removeAttribute('src');
        activeAudioEl.load();
      } catch {}
      activeAudioEl.remove();
      activeAudioEl = null;
    }
    activeVideoEl = null;
    activeSubtitleCues = [];
    subBox.classList.add('oasis-tr-hidden');
    videoBtn.lastChild.textContent = 'Озвучка (VOT)';
  };

  const attachVotAudio = (payload) => {
    detachVotAudio();
    const video = pickPrimaryVideo();
    if (!video || !payload || !payload.audioUrl) {
      return { attached: false };
    }

    currentOriginalVolume = clamp(
      typeof payload.originalVolume === 'number' ? payload.originalVolume : OPTS.defaultOriginalVolume,
      0,
      1,
    );
    currentDubVolume = clamp(
      typeof payload.dubVolume === 'number' ? payload.dubVolume : OPTS.defaultDubVolume,
      0,
      1,
    );
    showSubtitles = payload.showSubtitles !== false;
    activeSubtitleCues = Array.isArray(payload.subtitleCues) ? payload.subtitleCues : [];

    if (!videoOriginalVolumes.has(video)) {
      videoOriginalVolumes.set(video, video.volume);
    }
    video.volume = currentOriginalVolume;

    const audio = document.createElement('audio');
    audio.setAttribute(OVERLAY_ATTR, OVERLAY_VAL);
    audio.preload = 'auto';
    audio.src = payload.audioUrl;
    audio.volume = currentDubVolume;
    audio.playbackRate = video.playbackRate || 1;
    audio.style.display = 'none';
    document.documentElement.appendChild(audio);

    activeVideoEl = video;
    activeAudioEl = audio;
    videoBtn.lastChild.textContent = 'Озвучка активна';

    const syncTime = () => {
      if (!activeAudioEl || !activeVideoEl) return;
      if (Math.abs((activeAudioEl.currentTime || 0) - (activeVideoEl.currentTime || 0)) > 0.35) {
        try { activeAudioEl.currentTime = activeVideoEl.currentTime; } catch {}
      }
    };

    const onPlay = () => {
      syncTime();
      audio.playbackRate = video.playbackRate || 1;
      audio.play().catch(() => {});
    };
    const onPause = () => { audio.pause(); };
    const onSeeking = () => { try { audio.currentTime = video.currentTime; } catch {} };
    const onRateChange = () => { audio.playbackRate = video.playbackRate || 1; };
    const onTimeUpdate = () => {
      if (!video.paused) syncTime();
      updateSubtitles();
    };
    const onEnded = () => {
      audio.pause();
      subBox.classList.add('oasis-tr-hidden');
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', onSeeking);
    video.addEventListener('ratechange', onRateChange);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);

    activeVideoCleanup = () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('seeking', onSeeking);
      video.removeEventListener('seeked', onSeeking);
      video.removeEventListener('ratechange', onRateChange);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended', onEnded);
    };

    if (!video.paused) {
      onPlay();
    } else {
      syncTime();
    }
    return { attached: true };
  };

  const setVotVolumes = (originalVol, dubVol) => {
    if (typeof originalVol === 'number') {
      currentOriginalVolume = clamp(originalVol, 0, 1);
      if (activeVideoEl) activeVideoEl.volume = currentOriginalVolume;
    }
    if (typeof dubVol === 'number') {
      currentDubVolume = clamp(dubVol, 0, 1);
      if (activeAudioEl) activeAudioEl.volume = currentDubVolume;
    }
  };

  // --- Event Listeners ---
  const evaluateSelection = () => {
    if (disposed) return;
    const sel = window.getSelection();
    const raw = sel ? sel.toString() : '';
    const trimmed = raw.trim();
    if (!sel || sel.isCollapsed || trimmed.length < 2 || trimmed.length > 3000) {
      selectionText = '';
      selectionRect = null;
      selBtn.classList.add('oasis-tr-hidden');
      return;
    }
    let rect = null;
    try {
      if (sel.rangeCount > 0) {
        rect = sel.getRangeAt(0).getBoundingClientRect();
      }
    } catch {}
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      selBtn.classList.add('oasis-tr-hidden');
      return;
    }
    selectionText = trimmed;
    selectionRect = rect;
    selBtn.style.left = clamp(rect.left + rect.width / 2 - 48, 8, window.innerWidth - 116) + 'px';
    const top = rect.top - 36 < 8 ? rect.bottom + 8 : rect.top - 34;
    selBtn.style.top = clamp(top, 8, window.innerHeight - 36) + 'px';
    selBtn.classList.remove('oasis-tr-hidden');
  };

  const scheduleSelectionCheck = () => {
    if (selectionTimer) clearTimeout(selectionTimer);
    selectionTimer = setTimeout(evaluateSelection, 80);
  };

  const onMouseOver = (ev) => {
    const target = ev.target;
    if (!target || !(target instanceof Element)) return;
    if (target.tagName === 'IMG') {
      hoveredImg = target;
      positionHoverButtons();
    } else if (target.tagName === 'VIDEO') {
      hoveredVideo = target;
      positionHoverButtons();
    } else {
      const nearestVideo = target.closest ? target.closest('.html5-video-player, video') : null;
      if (nearestVideo) {
        const v = nearestVideo.tagName === 'VIDEO' ? nearestVideo : nearestVideo.querySelector('video');
        if (v) {
          hoveredVideo = v;
          positionHoverButtons();
        }
      }
    }
  };

  const onScrollOrResize = () => {
    for (const rec of imageOverlays.values()) positionImageOverlay(rec);
    positionHoverButtons();
    updateSubtitles();
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      selCard.classList.add('oasis-tr-hidden');
      selBtn.classList.add('oasis-tr-hidden');
    }
  };

  const mutationObserver = new MutationObserver(() => {
    if (hoveredImg && !hoveredImg.isConnected) hoveredImg = null;
    if (hoveredVideo && !hoveredVideo.isConnected) hoveredVideo = null;
    for (const [img, rec] of imageOverlays.entries()) {
      if (!img.isConnected) {
        rec.container.remove();
        imageOverlays.delete(img);
      }
    }
    positionHoverButtons();
  });

  document.addEventListener('mouseup', scheduleSelectionCheck, true);
  document.addEventListener('keyup', scheduleSelectionCheck, true);
  document.addEventListener('selectionchange', scheduleSelectionCheck, true);
  document.addEventListener('mouseover', onMouseOver, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true });
  window.addEventListener('resize', onScrollOrResize, { passive: true });
  if (document.body) {
    mutationObserver.observe(document.body, { childList: true, subtree: true });
  }
  document.documentElement.appendChild(host);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (selectionTimer) {
      clearTimeout(selectionTimer);
      selectionTimer = null;
    }
    detachVotAudio();
    revertPage();
    trackedNodes.clear();
    collectedById.clear();
    for (const rec of imageOverlays.values()) {
      rec.container.remove();
    }
    imageOverlays.clear();
    if (resizeObserver) resizeObserver.disconnect();
    mutationObserver.disconnect();
    document.removeEventListener('mouseup', scheduleSelectionCheck, true);
    document.removeEventListener('keyup', scheduleSelectionCheck, true);
    document.removeEventListener('selectionchange', scheduleSelectionCheck, true);
    document.removeEventListener('mouseover', onMouseOver, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', onScrollOrResize, true);
    window.removeEventListener('resize', onScrollOrResize);
    host.remove();
    document.querySelectorAll('[' + OVERLAY_ATTR + '="' + OVERLAY_VAL + '"]').forEach((el) => el.remove());
    delete window[GLOBAL_KEY];
    delete window[ACTIONS_KEY];
  };

  window[GLOBAL_KEY] = {
    collectTextNodes,
    applyTranslations,
    revertPage,
    showTranslatedPage,
    showSelectionCard,
    showImageOverlay,
    attachVotAudio,
    detachVotAudio,
    setVotVolumes,
    setSubtitlesVisible: (visible) => {
      showSubtitles = Boolean(visible);
      updateSubtitles();
    },
    consumeActions: () => {
      const items = Array.isArray(window[ACTIONS_KEY]) ? window[ACTIONS_KEY] : [];
      window[ACTIONS_KEY] = [];
      return items;
    },
    dispose,
  };
  return { mounted: true };
})();`;
}

/**
 * Extracts visible text nodes from the page and remembers them by ID inside the
 * mounted controller so batch translations can be applied preserving HTML markup.
 */
export function buildCollectPageTextsScript(maxNodes = 400): string {
  const safeMax = Math.max(1, Math.min(2000, Math.floor(maxNodes)));
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.collectTextNodes === 'function') {
    return ctrl.collectTextNodes(${safeMax});
  }
  return [];
})();`;
}

/**
 * Applies translated text nodes to the page while saving originals in a WeakMap
 * for instant revert. Accepts either `{ id, text }[]` from `buildCollectPageTextsScript`
 * or an `{ original: translated }` record.
 */
export function buildPageTranslateScript(
  entries: PageTranslationEntry[] | Record<string, string> = [],
): string {
  const entriesJson = safeJsonForScript(entries);
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.applyTranslations === 'function') {
    return ctrl.applyTranslations(${entriesJson});
  }
  return { count: 0 };
})();`;
}

/**
 * Restores all translated text nodes back to their original values.
 */
export function buildPageRevertScript(): string {
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.revertPage === 'function') {
    ctrl.revertPage();
    return { reverted: true };
  }
  return { reverted: false };
})();`;
}

/**
 * Renders translated OCR text blocks directly over the target image inside Shadow DOM
 * with an Original / Translation toggle button.
 */
export function buildShowImageOverlayScript(payload: ImageOverlayScriptPayload): string {
  const payloadJson = safeJsonForScript(payload);
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.showImageOverlay === 'function') {
    return ctrl.showImageOverlay(${payloadJson});
  }
  return { rendered: false };
})();`;
}

/**
 * Attaches a synchronized `<audio>` track for VOT video voiceover, ducks original
 * `<video>` volume, and optionally displays Russian/bilingual subtitles.
 */
export function buildAttachVotAudioScript(payload: AttachVotAudioScriptPayload): string {
  const payloadJson = safeJsonForScript(payload);
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.attachVotAudio === 'function') {
    return ctrl.attachVotAudio(${payloadJson});
  }
  return { attached: false };
})();`;
}

/**
 * Detaches any active VOT dubbing `<audio>` track and restores original `<video>` volume.
 */
export function buildDetachVotAudioScript(): string {
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.detachVotAudio === 'function') {
    ctrl.detachVotAudio();
    return { detached: true };
  }
  return { detached: false };
})();`;
}

/**
 * Updates live VOT original/dubbing volumes in the active tab.
 */
export function buildSetVotVolumesScript(originalVolume: number, dubVolume: number): string {
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.setVotVolumes === 'function') {
    ctrl.setVotVolumes(${Number(originalVolume) || 0}, ${Number(dubVolume) || 0});
    return { updated: true };
  }
  return { updated: false };
})();`;
}

/**
 * Toggles subtitle visibility on the active VOT overlay.
 */
export function buildSetVotSubtitlesVisibleScript(visible: boolean): string {
  return `(() => {
  const ctrl = window.__oasisTranslator;
  if (ctrl && typeof ctrl.setSubtitlesVisible === 'function') {
    ctrl.setSubtitlesVisible(${visible ? 'true' : 'false'});
    return { updated: true };
  }
  return { updated: false };
})();`;
}

/**
 * Completely removes translator Shadow DOM elements, listeners, observers,
 * dubbing audio elements, and restores original page text & video volume.
 */
export function buildTranslatorCleanupScript(): string {
  return `(() => {
  if (window.__oasisTranslator && typeof window.__oasisTranslator.dispose === 'function') {
    try { window.__oasisTranslator.dispose(); } catch {}
  }
  document.querySelectorAll('[data-oasis-overlay="translator"]').forEach((el) => el.remove());
  delete window.__oasisTranslator;
  delete window.__oasisTranslatorActions;
  return { cleaned: true };
})();`;
}
