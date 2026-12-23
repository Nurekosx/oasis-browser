import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { domainToASCII, fileURLToPath } from 'node:url';

export const RUSSIAN_ROOT_CA_FILE = 'Russian_Trusted_Root_CA.pem';
export const RUSSIAN_SUB_CA_FILE = 'Russian_Trusted_Sub_CA.pem';
export const RUSSIAN_CERT_FILES = [RUSSIAN_ROOT_CA_FILE, RUSSIAN_SUB_CA_FILE] as const;

const PEM_CERT_BLOCK_RE = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;
const MAX_CHAIN_DEPTH = 10;

export interface LoadedRussianCerts {
  certsDir: string;
  rootPem: string;
  subPem: string;
  pems: string[];
  rootCertificates: X509Certificate[];
  subCertificates: X509Certificate[];
  certificates: X509Certificate[];
}

export interface VerifyRussianCertChainResult {
  valid: boolean;
  reason: string;
  matchedRoot?: string;
}

export function extractPemBlocks(pemContent: string): string[] {
  const matches = pemContent.match(PEM_CERT_BLOCK_RE);
  return matches ? matches.map((block) => block.trim()) : [];
}

function hasCertFiles(dir: string): boolean {
  try {
    return RUSSIAN_CERT_FILES.every((file) => fs.existsSync(path.join(dir, file)));
  } catch {
    return false;
  }
}

export function resolveCertsDir(explicitCertsDir?: string): string {
  if (explicitCertsDir && explicitCertsDir.trim().length > 0) {
    return path.resolve(explicitCertsDir.trim());
  }

  const candidates: string[] = [];

  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (typeof resourcesPath === 'string' && resourcesPath.length > 0) {
    candidates.push(path.join(resourcesPath, 'certs'));
  }

  candidates.push(path.resolve(process.cwd(), 'resources', 'certs'));

  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(currentDir, '../../../resources/certs'));
    candidates.push(path.resolve(currentDir, '../../resources/certs'));
  } catch {
    // Ignore import.meta.url resolution issues in non-standard loaders.
  }

  for (const candidate of candidates) {
    if (hasCertFiles(candidate)) {
      return candidate;
    }
  }

  return candidates[0] ?? path.resolve(process.cwd(), 'resources', 'certs');
}

export function loadRussianCertsFromDir(explicitCertsDir?: string): LoadedRussianCerts {
  const certsDir = resolveCertsDir(explicitCertsDir);
  const rootPath = path.join(certsDir, RUSSIAN_ROOT_CA_FILE);
  const subPath = path.join(certsDir, RUSSIAN_SUB_CA_FILE);

  if (!fs.existsSync(rootPath)) {
    throw new Error(`Не найден файл корневого сертификата: ${rootPath}`);
  }
  if (!fs.existsSync(subPath)) {
    throw new Error(`Не найден файл промежуточного сертификата: ${subPath}`);
  }

  const rootPem = fs.readFileSync(rootPath, 'utf8');
  const subPem = fs.readFileSync(subPath, 'utf8');
  const rootBlocks = extractPemBlocks(rootPem);
  const subBlocks = extractPemBlocks(subPem);

  if (rootBlocks.length === 0) {
    throw new Error(`Файл ${RUSSIAN_ROOT_CA_FILE} не содержит PEM-сертификатов`);
  }
  if (subBlocks.length === 0) {
    throw new Error(`Файл ${RUSSIAN_SUB_CA_FILE} не содержит PEM-сертификатов`);
  }

  const rootCertificates = rootBlocks.map((block) => new X509Certificate(block));
  const subCertificates = subBlocks.map((block) => new X509Certificate(block));

  return {
    certsDir,
    rootPem,
    subPem,
    pems: [...rootBlocks, ...subBlocks],
    rootCertificates,
    subCertificates,
    certificates: [...rootCertificates, ...subCertificates],
  };
}

export function extractCommonName(dn: string): string | undefined {
  const match = dn.match(/(?:^|\n|,)\s*CN=([^\n,]+)/i);
  return match ? match[1].trim() : undefined;
}

export function normalizeThumbprint(value: string): string {
  return value.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
}

export function mentionsRussianTrustedCa(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('russian trusted') ||
    lower.includes('ministry of digital development') ||
    lower.includes('минцифр')
  );
}

function normalizeHostname(rawHostname: string): string {
  const trimmed = rawHostname.trim();
  const unbracketed =
    trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  const noTrailingDot = unbracketed.replace(/\.+$/, '');
  if (!noTrailingDot) {
    return '';
  }
  if (net.isIP(noTrailingDot) !== 0) {
    return noTrailingDot.toLowerCase();
  }
  const ascii = domainToASCII(noTrailingDot);
  return (ascii || noTrailingDot).toLowerCase();
}

function checkCertValidityWindow(cert: X509Certificate, nowMs: number): { valid: boolean; reason?: string } {
  const fromMs = Date.parse(cert.validFrom);
  const toMs = Date.parse(cert.validTo);

  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
    return { valid: false, reason: 'Некорректные даты действия сертификата' };
  }
  if (nowMs < fromMs) {
    return { valid: false, reason: `Срок действия сертификата ещё не наступил (${cert.validFrom})` };
  }
  if (nowMs > toMs) {
    return { valid: false, reason: `Срок действия сертификата истёк (${cert.validTo})` };
  }
  return { valid: true };
}

function verifyHostnameMatch(leaf: X509Certificate, hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return false;
  }

  try {
    if (net.isIP(normalized) !== 0) {
      return leaf.checkIP(normalized) !== undefined;
    }
    return (
      leaf.checkHost(normalized, {
        wildcards: true,
        partialWildcards: false,
        singleLabelSubdomains: false,
      }) !== undefined
    );
  } catch {
    return false;
  }
}

function verifyIssuedAndSigned(cert: X509Certificate, issuer: X509Certificate): boolean {
  try {
    if (!issuer.ca) {
      return false;
    }
    if (!cert.checkIssued(issuer)) {
      return false;
    }
    return cert.verify(issuer.publicKey);
  } catch {
    return false;
  }
}

function parseChainPems(chainPems: string[]): X509Certificate[] {
  const parsed: X509Certificate[] = [];
  for (const rawEntry of chainPems) {
    if (typeof rawEntry !== 'string' || rawEntry.trim().length === 0) {
      continue;
    }
    const blocks = extractPemBlocks(rawEntry);
    if (blocks.length > 0) {
      for (const block of blocks) {
        parsed.push(new X509Certificate(block));
      }
    } else {
      parsed.push(new X509Certificate(rawEntry));
    }
  }
  return parsed;
}

function isValidTrustedAnchorChain(
  anchor: X509Certificate,
  trustedCas: X509Certificate[],
  nowMs: number,
  visited: Set<string>,
): boolean {
  if (!anchor.ca) {
    return false;
  }
  if (!checkCertValidityWindow(anchor, nowMs).valid) {
    return false;
  }

  // Self-signed root CA anchor inside the pinned list.
  if (verifyIssuedAndSigned(anchor, anchor)) {
    return true;
  }

  // Intermediate CA pinned in trustedCas: ensure its issuer is also valid (or pinned validly).
  const nextVisited = new Set(visited);
  nextVisited.add(anchor.fingerprint256);

  for (const parent of trustedCas) {
    if (nextVisited.has(parent.fingerprint256)) {
      continue;
    }
    if (verifyIssuedAndSigned(anchor, parent)) {
      if (isValidTrustedAnchorChain(parent, trustedCas, nowMs, nextVisited)) {
        return true;
      }
    }
  }

  // If the pinned list explicitly contains only an intermediate CA without its root,
  // accept the explicitly pinned valid intermediate itself.
  const hasAnyOtherIssuer = trustedCas.some(
    (candidate) =>
      candidate.fingerprint256 !== anchor.fingerprint256 &&
      candidate.subject === anchor.issuer,
  );
  return !hasAnyOtherIssuer;
}

export function verifyRussianCertChain(
  chainPems: string[],
  hostname: string,
  trustedCas: X509Certificate[],
  now: Date = new Date(),
): VerifyRussianCertChainResult {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    return { valid: false, reason: 'Передана некорректная дата проверки сертификата' };
  }

  if (!Array.isArray(trustedCas) || trustedCas.length === 0) {
    return { valid: false, reason: 'Список доверенных сертификатов НУЦ Минцифры РФ пуст' };
  }

  if (!Array.isArray(chainPems) || chainPems.length === 0) {
    return { valid: false, reason: 'Сервер не предоставил цепочку сертификатов' };
  }

  const normalizedHost = normalizeHostname(hostname);
  if (!normalizedHost) {
    return { valid: false, reason: 'Пустое имя хоста для проверки сертификата' };
  }

  let chain: X509Certificate[];
  try {
    chain = parseChainPems(chainPems);
  } catch {
    return { valid: false, reason: 'Некорректный формат PEM-сертификата в цепочке' };
  }

  if (chain.length === 0) {
    return { valid: false, reason: 'Цепочка сертификатов не содержит валидных PEM-блоков' };
  }

  const leaf = chain[0];
  const leafValidity = checkCertValidityWindow(leaf, nowMs);
  if (!leafValidity.valid) {
    return { valid: false, reason: leafValidity.reason ?? 'Сертификат сайта недействителен по сроку' };
  }

  if (!verifyHostnameMatch(leaf, normalizedHost)) {
    return {
      valid: false,
      reason: `Домен "${normalizedHost}" не совпадает с SAN/CN сертификата`,
    };
  }

  const trustedByFp = new Map<string, X509Certificate>();
  for (const ca of trustedCas) {
    if (ca && ca.ca) {
      trustedByFp.set(ca.fingerprint256, ca);
    }
  }

  if (trustedByFp.size === 0) {
    return { valid: false, reason: 'Среди доверенных сертификатов нет валидных CA' };
  }

  const intermediates = chain.slice(1);
  let lastValidityFailure: string | undefined;

  const walk = (current: X509Certificate, depth: number, visited: Set<string>): VerifyRussianCertChainResult | null => {
    if (depth > MAX_CHAIN_DEPTH) {
      return null;
    }

    // 1. Check whether an already-visited intermediate itself matches a pinned trusted CA.
    if (depth > 0) {
      const exactTrusted = trustedByFp.get(current.fingerprint256);
      if (exactTrusted) {
        const anchorCheck = checkCertValidityWindow(exactTrusted, nowMs);
        if (!anchorCheck.valid) {
          lastValidityFailure = anchorCheck.reason;
          return null;
        }
        if (isValidTrustedAnchorChain(exactTrusted, [...trustedByFp.values()], nowMs, visited)) {
          return {
            valid: true,
            reason: 'Цепочка подтверждена доверенным сертификатом НУЦ Минцифры РФ',
            matchedRoot: extractCommonName(exactTrusted.subject) ?? exactTrusted.fingerprint256,
          };
        }
        lastValidityFailure = 'Корневой или промежуточный сертификат НУЦ Минцифры РФ недействителен по сроку';
        return null;
      }
    }

    // 2. Check direct cryptographic signature against any pinned Russian Trusted CA.
    for (const trusted of trustedByFp.values()) {
      if (visited.has(trusted.fingerprint256) && trusted.fingerprint256 !== current.fingerprint256) {
        continue;
      }
      if (!verifyIssuedAndSigned(current, trusted)) {
        continue;
      }
      const trustedWindow = checkCertValidityWindow(trusted, nowMs);
      if (!trustedWindow.valid) {
        lastValidityFailure = trustedWindow.reason;
        continue;
      }
      if (!isValidTrustedAnchorChain(trusted, [...trustedByFp.values()], nowMs, visited)) {
        lastValidityFailure = 'Цепочка до корневого сертификата НУЦ Минцифры РФ недействительна по сроку';
        continue;
      }
      return {
        valid: true,
        reason: 'Цепочка криптографически подтверждена НУЦ Минцифры РФ',
        matchedRoot: extractCommonName(trusted.subject) ?? trusted.fingerprint256,
      };
    }

    // 3. Follow valid intermediate CA certificates from the presented chain (cycle-protected).
    for (const candidate of intermediates) {
      if (visited.has(candidate.fingerprint256)) {
        continue;
      }
      if (!verifyIssuedAndSigned(current, candidate)) {
        continue;
      }
      const candidateWindow = checkCertValidityWindow(candidate, nowMs);
      if (!candidateWindow.valid) {
        lastValidityFailure = `Промежуточный сертификат недействителен: ${candidateWindow.reason}`;
        continue;
      }
      const nextVisited = new Set(visited);
      nextVisited.add(candidate.fingerprint256);
      const result = walk(candidate, depth + 1, nextVisited);
      if (result?.valid) {
        return result;
      }
    }

    return null;
  };

  const initialVisited = new Set<string>([leaf.fingerprint256]);
  const verified = walk(leaf, 0, initialVisited);
  if (verified) {
    return verified;
  }

  return {
    valid: false,
    reason:
      lastValidityFailure ??
      'Цепочка сертификатов не доходит до доверенного корня НУЦ Минцифры РФ',
  };
}
