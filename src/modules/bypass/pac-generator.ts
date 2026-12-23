import { domainToASCII } from 'node:url';

export const DEFAULT_BYPASS_DOMAINS: readonly string[] = [
  'youtube.com',
  'youtu.be',
  'googlevideo.com',
  'ytimg.com',
  'discord.com',
  'discordapp.com',
  'discord.gg',
  'instagram.com',
  'x.com',
];

export const ALWAYS_DIRECT_TLDS: readonly string[] = ['.ru', '.рф', '.xn--p1ai', '.su'];

export const ALWAYS_DIRECT_DOMAINS: readonly string[] = [
  'gosuslugi.ru',
  'sberbank.ru',
  'vtb.ru',
  'tbank.ru',
  'ya.ru',
  'yandex.ru',
];

const SAFE_HOST_RE = /^[a-zA-Z0-9.-]+$|^\[[0-9a-fA-F:]+\]$/;

export function normalizeDomainPattern(raw: string): string {
  let value = raw.trim().toLowerCase();
  if (!value) {
    return '';
  }

  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split(/[/?#]/, 1)[0] ?? '';
  value = value.replace(/:\d+$/, '');
  value = value.replace(/^\*\./, '');
  value = value.replace(/^\.+|\.+$/g, '');

  if (!value || /\s/.test(value)) {
    return '';
  }

  return value;
}

function expandDomainVariants(domain: string): string[] {
  const normalized = normalizeDomainPattern(domain);
  if (!normalized) {
    return [];
  }

  const variants = new Set<string>([normalized]);
  const ascii = domainToASCII(normalized).toLowerCase();
  if (ascii && ascii !== normalized) {
    variants.add(ascii);
  }
  return Array.from(variants);
}

export function parseProxyUrlToPacDirective(proxyUrl: string): string | null {
  const trimmed = proxyUrl.trim();
  if (!trimmed) {
    return null;
  }

  const candidate = trimmed.includes('://') ? trimmed : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  let keyword: 'SOCKS5' | 'PROXY' | 'HTTPS' | null = null;
  if (protocol === 'socks5:' || protocol === 'socks5h:' || protocol === 'socks:') {
    keyword = 'SOCKS5';
  } else if (protocol === 'http:') {
    keyword = 'PROXY';
  } else if (protocol === 'https:') {
    keyword = 'HTTPS';
  }

  if (!keyword) {
    return null;
  }

  const hostname = parsed.hostname.trim();
  if (!hostname || !SAFE_HOST_RE.test(hostname)) {
    return null;
  }

  const defaultPort = protocol === 'https:' ? 443 : protocol === 'http:' ? 80 : 1080;
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }

  return `${keyword} ${hostname}:${port}`;
}

export function generatePacScript(
  proxyUrl: string,
  targetDomains: readonly string[] = DEFAULT_BYPASS_DOMAINS,
): string {
  const directive = parseProxyUrlToPacDirective(proxyUrl);

  const normalizedTargets = new Set<string>();
  for (const domain of targetDomains) {
    for (const variant of expandDomainVariants(domain)) {
      normalizedTargets.add(variant);
    }
  }

  const directDomainsJson = JSON.stringify(ALWAYS_DIRECT_DOMAINS);
  const directTldsJson = JSON.stringify(ALWAYS_DIRECT_TLDS);
  const targetDomainsJson = JSON.stringify(Array.from(normalizedTargets));
  const directiveJson = JSON.stringify(directive ?? 'DIRECT');

  return `function isPrivateIpv4(host) {
  var parts = host.split('.');
  if (parts.length !== 4) return false;
  var octets = [];
  for (var i = 0; i < 4; i++) {
    if (!/^\\d{1,3}$/.test(parts[i])) return false;
    var n = parseInt(parts[i], 10);
    if (n < 0 || n > 255) return false;
    octets.push(n);
  }
  var a = octets[0];
  var b = octets[1];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function matchesDomain(host, domain) {
  return host === domain || host.slice(-(domain.length + 1)) === '.' + domain;
}

function FindProxyForURL(url, host) {
  if (!host) return 'DIRECT';
  var h = String(host).toLowerCase().replace(/^\\[|\\]$/g, '').replace(/\\.+$/, '');
  if (!h || h === 'localhost' || matchesDomain(h, 'localhost') || h === '::1') {
    return 'DIRECT';
  }
  if (h.indexOf('.') === -1 && h.indexOf(':') === -1) {
    return 'DIRECT';
  }
  if (isPrivateIpv4(h)) {
    return 'DIRECT';
  }

  var directTlds = ${directTldsJson};
  for (var t = 0; t < directTlds.length; t++) {
    var tld = directTlds[t];
    if (h === tld.slice(1) || h.slice(-tld.length) === tld) {
      return 'DIRECT';
    }
  }

  var directDomains = ${directDomainsJson};
  for (var d = 0; d < directDomains.length; d++) {
    if (matchesDomain(h, directDomains[d])) {
      return 'DIRECT';
    }
  }

  var proxyDirective = ${directiveJson};
  if (proxyDirective === 'DIRECT') {
    return 'DIRECT';
  }

  var targetDomains = ${targetDomainsJson};
  for (var i = 0; i < targetDomains.length; i++) {
    if (matchesDomain(h, targetDomains[i])) {
      return proxyDirective;
    }
  }

  return 'DIRECT';
}
`;
}

export function toPacDataUrl(pacScript: string): string {
  const base64 = Buffer.from(pacScript, 'utf8').toString('base64');
  return `data:application/x-ns-proxy-autoconfig;base64,${base64}`;
}
