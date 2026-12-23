import { ipcRenderer } from 'electron';

/**
 * Minimal sandboxed preload for untrusted web tabs.
 * Intentionally does NOT expose any API on window via contextBridge.
 */

const ALLOWED_TAB_INVOKE_CHANNELS = new Set<string>([
  'translator:translate-text',
  'translator:ocr-image',
  'translator:toggle-video',
  'vault:autofill',
]);

interface TabCommandMessage {
  channel?: unknown;
  payload?: unknown;
}

function clearOverlays(moduleId?: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  const selector = moduleId
    ? `[data-oasis-overlay="${moduleId.replace(/"/g, '')}"]`
    : '[data-oasis-overlay]';
  const nodes = document.querySelectorAll(selector);
  nodes.forEach((node) => {
    node.remove();
  });
}

// Internal overlay invocation helper (never attached to window).
export function invokeAllowedOverlayChannel<T = unknown>(
  channel: string,
  payload?: unknown,
): Promise<T> {
  if (!ALLOWED_TAB_INVOKE_CHANNELS.has(channel)) {
    return Promise.reject(new Error(`Disallowed tab IPC channel: ${channel}`));
  }
  return ipcRenderer.invoke(channel, payload) as Promise<T>;
}

ipcRenderer.on('oasis:tab-command', (_event, message: TabCommandMessage) => {
  if (!message || typeof message.channel !== 'string') {
    return;
  }

  switch (message.channel) {
    case 'oasis:clear-overlays':
    case 'overlay:clear':
      clearOverlays();
      break;
    case 'oasis:clear-module-overlays':
      if (typeof message.payload === 'string' && message.payload.length > 0) {
        clearOverlays(message.payload);
      }
      break;
    default:
      break;
  }
});
