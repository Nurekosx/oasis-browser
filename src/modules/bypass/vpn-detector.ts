import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { VpnStatusState } from '../../shared/types.ts';

const execFileAsync = promisify(execFile);

export const DEFAULT_LAN_EXCLUSIONS: readonly string[] = [
  'Radmin VPN',
  'Hamachi',
  'ZeroTier',
];

export const VPN_POLL_INTERVAL_MS = 3000;

export interface NetworkAdapterInfo {
  name: string;
  description?: string;
  status: string;
  interfaceType?: string;
}

export interface SystemProxyInfo {
  enabled: boolean;
  server?: string;
}

export interface VpnProbeSnapshot {
  adapters: NetworkAdapterInfo[];
  systemProxy: SystemProxyInfo;
}

export interface ClassifiedVpnResult extends VpnStatusState {
  statusMessage: string;
}

const GENERIC_TUN_RE = /(?:^|[^a-z0-9])u?tun\d*(?:$|[^a-z0-9])/i;

function normalizeText(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function matchesLanExclusion(adapter: NetworkAdapterInfo, lanExclusions: readonly string[]): boolean {
  const nameLower = normalizeText(adapter.name);
  const descLower = normalizeText(adapter.description);

  for (const rawPattern of lanExclusions) {
    const pattern = rawPattern.trim().toLowerCase();
    if (!pattern) {
      continue;
    }
    if (nameLower.includes(pattern) || descLower.includes(pattern)) {
      return true;
    }
  }

  return false;
}

function detectInternetVpnKind(
  adapter: NetworkAdapterInfo,
): 'wintun' | 'wireguard' | 'tap' | 'other' | null {
  const combined = `${adapter.name} ${adapter.description ?? ''}`.toLowerCase();

  if (combined.includes('stealthsurf') || combined.includes('wintun')) {
    return 'wintun';
  }
  if (combined.includes('wireguard') || combined.includes('amnezia')) {
    return 'wireguard';
  }
  if (
    combined.includes('tap-windows') ||
    combined.includes('openvpn') ||
    combined.includes('sing-box')
  ) {
    return 'tap';
  }
  if (GENERIC_TUN_RE.test(combined)) {
    return 'other';
  }
  return null;
}

const KIND_PRIORITY: Record<'wintun' | 'wireguard' | 'tap' | 'other', number> = {
  wintun: 4,
  wireguard: 3,
  tap: 2,
  other: 1,
};

export function classifyNetworkAdapters(
  adapters: readonly NetworkAdapterInfo[],
  lanExclusions: readonly string[] = DEFAULT_LAN_EXCLUSIONS,
  systemProxyEnabled = false,
  systemProxyServer?: string,
  nowMs: number = Date.now(),
): ClassifiedVpnResult {
  const ignoredLanAdapters: string[] = [];
  const ignoredSeen = new Set<string>();

  let matchedAdapter: { name: string; kind: 'wintun' | 'wireguard' | 'tap' | 'other'; priority: number } | null = null;

  for (const adapter of adapters) {
    if (!adapter || typeof adapter.name !== 'string') {
      continue;
    }

    const isUp = normalizeText(adapter.status) === 'up';

    // Always exclude configured LAN adapters (Radmin VPN, Hamachi, ZeroTier, etc.).
    if (matchesLanExclusion(adapter, lanExclusions)) {
      if (isUp && !ignoredSeen.has(adapter.name)) {
        ignoredSeen.add(adapter.name);
        ignoredLanAdapters.push(adapter.name);
      }
      continue;
    }

    // Ignore disconnected, disabled, or down interfaces.
    if (!isUp) {
      continue;
    }

    const kind = detectInternetVpnKind(adapter);
    if (!kind) {
      continue;
    }

    const priority = KIND_PRIORITY[kind];
    if (!matchedAdapter || priority > matchedAdapter.priority) {
      matchedAdapter = { name: adapter.name, kind, priority };
    }
  }

  let vpnActive = false;
  let activeAdapter: string | undefined;
  let adapterKind: VpnStatusState['adapterKind'];

  if (matchedAdapter) {
    vpnActive = true;
    activeAdapter = matchedAdapter.name;
    adapterKind = matchedAdapter.kind;
  } else if (systemProxyEnabled) {
    vpnActive = true;
    adapterKind = 'proxy';
    const trimmedServer = systemProxyServer?.trim();
    activeAdapter = trimmedServer ? `Системный прокси (${trimmedServer})` : 'Системный VPN-прокси';
  }

  const bypassPaused = vpnActive;
  const statusMessage = vpnActive
    ? `Обход на паузе (активен VPN: ${activeAdapter})`
    : ignoredLanAdapters.length > 0
      ? `Обход работает (LAN исключён: ${ignoredLanAdapters.join(', ')})`
      : 'Обход работает';

  return {
    vpnActive,
    activeAdapter,
    adapterKind,
    ignoredLanAdapters,
    bypassPaused,
    checkedAt: nowMs,
    statusMessage,
  };
}

export function getAdaptersFromOsNetworkInterfaces(): NetworkAdapterInfo[] {
  const map = os.networkInterfaces();
  const result: NetworkAdapterInfo[] = [];

  for (const [name, entries] of Object.entries(map)) {
    if (!entries || entries.length === 0) {
      continue;
    }
    const hasActiveAddress = entries.some((entry) => !entry.internal && Boolean(entry.address));
    if (!hasActiveAddress) {
      continue;
    }
    result.push({
      name,
      description: '',
      status: 'Up',
    });
  }

  return result;
}

interface RawPsAdapter {
  Name?: string;
  InterfaceDescription?: string;
  Status?: string;
}

interface RawPsProbe {
  Adapters?: RawPsAdapter[] | RawPsAdapter | null;
  ProxyEnable?: number | string | null;
  ProxyServer?: string | null;
}

async function querySystemProxyViaReg(): Promise<SystemProxyInfo> {
  if (process.platform !== 'win32') {
    return { enabled: false };
  }

  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      { timeout: 1500, windowsHide: true, encoding: 'utf8' },
    );

    const enableMatch = stdout.match(/^\s*ProxyEnable\s+REG_DWORD\s+(0x[0-9a-fA-F]+|\d+)/m);
    const serverMatch = stdout.match(/^\s*ProxyServer\s+REG_SZ\s+(.+)$/m);

    const rawEnable = enableMatch?.[1];
    const enabled = rawEnable ? Number.parseInt(rawEnable, rawEnable.startsWith('0x') ? 16 : 10) === 1 : false;
    const server = serverMatch?.[1]?.trim();

    return {
      enabled: enabled && Boolean(server),
      server: server || undefined,
    };
  } catch {
    return { enabled: false };
  }
}

export async function probeWindowsNetworkState(): Promise<VpnProbeSnapshot> {
  if (process.platform !== 'win32') {
    return {
      adapters: getAdaptersFromOsNetworkInterfaces(),
      systemProxy: { enabled: false },
    };
  }

  const psScript = [
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
    '$adapters = @(Get-NetAdapter -ErrorAction SilentlyContinue | Select-Object Name, InterfaceDescription, Status)',
    '$inet = Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" -ErrorAction SilentlyContinue',
    '[pscustomobject]@{ Adapters = $adapters; ProxyEnable = $inet.ProxyEnable; ProxyServer = $inet.ProxyServer } | ConvertTo-Json -Depth 3 -Compress',
  ].join('; ');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 2500, windowsHide: true, encoding: 'utf8' },
    );

    const trimmed = stdout.trim();
    if (!trimmed) {
      return {
        adapters: getAdaptersFromOsNetworkInterfaces(),
        systemProxy: await querySystemProxyViaReg(),
      };
    }

    const parsed = JSON.parse(trimmed) as RawPsProbe;
    const rawAdapters = parsed.Adapters
      ? Array.isArray(parsed.Adapters)
        ? parsed.Adapters
        : [parsed.Adapters]
      : [];

    const adapters: NetworkAdapterInfo[] = rawAdapters
      .filter((item): item is RawPsAdapter => Boolean(item && typeof item.Name === 'string'))
      .map((item) => ({
        name: item.Name ?? '',
        description: item.InterfaceDescription ?? '',
        status: item.Status ?? '',
      }));

    const proxyEnable = Number(parsed.ProxyEnable ?? 0) === 1;
    const proxyServer = typeof parsed.ProxyServer === 'string' ? parsed.ProxyServer.trim() : '';

    return {
      adapters: adapters.length > 0 ? adapters : getAdaptersFromOsNetworkInterfaces(),
      systemProxy: {
        enabled: proxyEnable && proxyServer.length > 0,
        server: proxyServer || undefined,
      },
    };
  } catch {
    return {
      adapters: getAdaptersFromOsNetworkInterfaces(),
      systemProxy: await querySystemProxyViaReg(),
    };
  }
}
