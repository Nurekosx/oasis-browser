import { contextBridge, ipcRenderer } from 'electron';
import { OASIS_IPC } from '../shared/ipc-channels.ts';

function collectAllowedChannels(): Set<string> {
  const allowed = new Set<string>();
  for (const group of Object.values(OASIS_IPC)) {
    for (const channel of Object.values(group)) {
      if (typeof channel === 'string') {
        allowed.add(channel);
      }
    }
  }
  return allowed;
}

const ALLOWED_CHANNELS = collectAllowedChannels();

function assertAllowedChannel(channel: string): void {
  if (!ALLOWED_CHANNELS.has(channel)) {
    throw new Error(`Oasis UI IPC blocked disallowed channel: ${channel}`);
  }
}

export interface OasisUiBridge {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  on(channel: string, listener: (...args: unknown[]) => void): () => void;
}

const bridge: OasisUiBridge = {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
    assertAllowedChannel(channel);
    return ipcRenderer.invoke(channel, ...args) as Promise<T>;
  },
  on(channel: string, listener: (...args: unknown[]) => void): () => void {
    assertAllowedChannel(channel);
    const wrapped = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => {
      listener(...args);
    };
    ipcRenderer.on(channel, wrapped);
    return (): void => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('oasis', bridge);
