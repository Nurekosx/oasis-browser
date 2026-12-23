
export type BypassMode = 'auto' | 'pac' | 'direct';

export interface BypassConfig {
  mode: BypassMode;
  proxyUrl: string;
  targetDomains: string[];
  dohUrl: string;
  dpiBinaryPath: string;
  dpiArgs: string[];
}

export type BypassRoutingReason = 'vpn' | 'direct' | 'dpi' | 'proxy' | 'unconfigured';

export interface BypassRoutingOptions {
  vpnActive: boolean;
}

export interface BypassRouting {
  pause: boolean;
  reason: BypassRoutingReason;
  startDpi: boolean;
  /** Proxy URL to install in the PAC, or null when traffic must go DIRECT. */
  proxyUrl: string | null;
  effectiveRouting: 'pac' | 'system' | 'direct';
  /** False when the user has neither a DPI binary nor an explicit proxy: the PAC must not point at a dead port. */
  proxyConfigured: boolean;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const DEFAULT_PROXY_PORT = 1080;

function normalizeHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

/**
 * The shipped default points at 127.0.0.1:1080, which is only alive when a local DPI helper
 * (ciadpi/byedpi) is running. If that port is closed and the PAC still uses it, every target
 * domain fails with a SOCKS connection error while the UI claims the bypass is active.
 */
export function isDefaultLocalProxy(proxyUrl: string): boolean {
  const raw = proxyUrl.trim();
  if (!raw) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw.includes('://') ? raw : `socks5://${raw}`);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (!['socks5:', 'socks5h:', 'socks:'].includes(protocol)) {
    return false;
  }
  if (!LOCAL_HOSTS.has(normalizeHost(parsed.hostname))) {
    return false;
  }

  const port = parsed.port ? Number.parseInt(parsed.port, 10) : DEFAULT_PROXY_PORT;
  return port === DEFAULT_PROXY_PORT;
}

function parseHostPort(raw: string, fallbackHost: string, fallbackPort: number): { host: string; port: number } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { host: fallbackHost, port: fallbackPort };
  }

  try {
    const parsed = new URL(trimmed.includes('://') ? trimmed : `socks5://${trimmed}`);
    const host = normalizeHost(parsed.hostname) || fallbackHost;
    const port = parsed.port ? Number.parseInt(parsed.port, 10) : fallbackPort;
    if (Number.isInteger(port) && port > 0 && port < 65536) {
      return { host, port };
    }
  } catch {
    // Ignore malformed values and use the fallback.
  }

  return { host: fallbackHost, port: fallbackPort };
}

/**
 * The managed DPI helper listens locally. Derive the address/port it will expose from its
 * arguments (`-i/--listen`, `-p/--port`) so the PAC never points at a different port than the
 * helper actually binds (e.g. after the user changes the port in the args field).
 */
export function parseDpiListenAddress(args: readonly string[]): string {
  const parsed = parseHostPort('', '127.0.0.1', DEFAULT_PROXY_PORT);
  let host = parsed.host;
  let port = parsed.port;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if ((arg === '-i' || arg === '--listen' || arg === '--bind') && args[i + 1] !== undefined) {
      host = args[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith('--listen=') || arg.startsWith('--bind=')) {
      host = arg.slice(arg.indexOf('=') + 1);
      continue;
    }
    if ((arg === '-p' || arg === '--port') && args[i + 1] !== undefined) {
      const next = Number.parseInt(args[i + 1], 10);
      if (Number.isInteger(next) && next > 0 && next < 65536) {
        port = next;
      }
      i += 1;
      continue;
    }
    if (arg.startsWith('--port=')) {
      const next = Number.parseInt(arg.slice('--port='.length), 10);
      if (Number.isInteger(next) && next > 0 && next < 65536) {
        port = next;
      }
    }
  }

  // A PAC proxy must be reachable by URL; a wildcard bind address is not.
  if (host === '0.0.0.0' || host === '::') {
    host = '127.0.0.1';
  }

  return `socks5://${host}:${port}`;
}

/**
 * Decide what the bypass module should do for the current network state.
 *
 * Rules:
 * - an active internet VPN or explicit "direct" mode wins: stop the helper, use DIRECT/system;
 * - a DPI binary is configured: start it and route the target domains to its local SOCKS port;
 * - otherwise, only a proxy that is not the default dead localhost:1080 is used;
 * - with neither, keep DIRECT and report "not configured" instead of installing a PAC that
 *   blackholes traffic.
 */
export function resolveBypassRouting(
  config: BypassConfig,
  options: BypassRoutingOptions,
): BypassRouting {
  if (options.vpnActive) {
    return {
      pause: true,
      reason: 'vpn',
      startDpi: false,
      proxyUrl: null,
      effectiveRouting: 'system',
      proxyConfigured: false,
    };
  }

  if (config.mode === 'direct') {
    return {
      pause: false,
      reason: 'direct',
      startDpi: false,
      proxyUrl: null,
      effectiveRouting: 'direct',
      proxyConfigured: false,
    };
  }

  const hasDpi = config.dpiBinaryPath.trim().length > 0;
  const hasExplicitProxy =
    config.proxyUrl.trim().length > 0 && !isDefaultLocalProxy(config.proxyUrl);

  if (hasDpi) {
    return {
      pause: false,
      reason: 'dpi',
      startDpi: true,
      proxyUrl: parseDpiListenAddress(config.dpiArgs),
      effectiveRouting: 'pac',
      proxyConfigured: true,
    };
  }

  if (hasExplicitProxy) {
    return {
      pause: false,
      reason: 'proxy',
      startDpi: false,
      proxyUrl: config.proxyUrl.trim(),
      effectiveRouting: 'pac',
      proxyConfigured: true,
    };
  }

  return {
    pause: false,
    reason: 'unconfigured',
    startDpi: false,
    proxyUrl: null,
    effectiveRouting: 'system',
    proxyConfigured: false,
  };
}
