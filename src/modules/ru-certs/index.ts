import { execFile } from 'node:child_process';
import type { X509Certificate } from 'node:crypto';
import https from 'node:https';
import path from 'node:path';
import tls from 'node:tls';
import { promisify } from 'node:util';
import type { ITabController } from '../../shared/host-contracts.ts';
import { OASIS_IPC } from '../../shared/ipc-channels.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';
import {
  RUSSIAN_ROOT_CA_FILE,
  RUSSIAN_SUB_CA_FILE,
  extractCommonName,
  loadRussianCertsFromDir,
  mentionsRussianTrustedCa,
  normalizeThumbprint,
  resolveCertsDir,
  verifyRussianCertChain,
} from './x509-verifier.ts';
import type { LoadedRussianCerts } from './x509-verifier.ts';

const execFileAsync = promisify(execFile);

const RU_CERTS_MODE_SETTING_KEY = 'ruCerts.mode';
const DEFAULT_PROBE_URLS = [
  'https://www.gosuslugi.ru',
  'https://www.sberbank.ru',
  'https://www.vtb.ru',
  'https://www.tbank.ru',
] as const;

const CHROMIUM_USE_DEFAULT_RESULT = -3;
const CHROMIUM_ERR_CERT_AUTHORITY_INVALID = -202;

export type RuCertsMode = 'oasis' | 'system';

export interface CertStoreStatus {
  present: boolean;
  currentUserRoot: boolean;
  localMachineRoot: boolean;
  matchedSubjects: string[];
  matchedThumbprints: string[];
  error?: string;
}

export interface SiteProbeResult {
  url: string;
  hostname: string;
  ok: boolean;
  statusCode?: number;
  latencyMs: number;
  authorized: boolean;
  issuer?: string;
  subject?: string;
  error?: string;
}

export interface RuCertsStatusPayload {
  mode: RuCertsMode;
  certsLoaded: boolean;
  certsDir: string;
  rootFingerprint256?: string;
  subFingerprint256?: string;
  rootValidTo?: string;
  subValidTo?: string;
  store: CertStoreStatus;
  lastError?: string;
}

export interface InstallCertResult {
  ok: boolean;
  cancelled?: boolean;
  message: string;
  output?: string;
  error?: string;
}

export interface RuCertsDeps {
  tabs: ITabController;
  certsDir?: string;
}

interface ElectronCertificateLike {
  data?: string;
  fingerprint?: string;
  issuerName?: string;
  subjectName?: string;
  issuerCert?: ElectronCertificateLike;
}

interface ElectronVerifyRequestLike {
  hostname: string;
  certificate?: ElectronCertificateLike;
  validatedCertificate?: ElectronCertificateLike;
  verificationResult?: string;
  errorCode: number;
}

interface ElectronSessionLike {
  setCertificateVerifyProc(
    proc:
      | ((request: ElectronVerifyRequestLike, callback: (verificationResult: number) => void) => void)
      | null,
  ): void;
}

function getElectronSession(tabs: ITabController): ElectronSessionLike | null {
  const session = tabs.getSession() as Partial<ElectronSessionLike> | null | undefined;
  if (!session || typeof session.setCertificateVerifyProc !== 'function') {
    return null;
  }
  return session as ElectronSessionLike;
}

function collectCertificateChainPems(cert: ElectronCertificateLike | undefined): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let current: ElectronCertificateLike | undefined = cert;

  while (current && typeof current.data === 'string' && current.data.length > 0 && chain.length < 16) {
    const key = current.fingerprint || current.data;
    if (seen.has(key)) {
      break;
    }
    seen.add(key);
    chain.push(current.data);
    current =
      current.issuerCert && current.issuerCert !== current ? current.issuerCert : undefined;
  }

  return chain;
}

function requestClaimsRussianCa(request: ElectronVerifyRequestLike, chainPems: string[]): boolean {
  if (request.certificate?.issuerName && mentionsRussianTrustedCa(request.certificate.issuerName)) {
    return true;
  }
  if (
    request.validatedCertificate?.issuerName &&
    mentionsRussianTrustedCa(request.validatedCertificate.issuerName)
  ) {
    return true;
  }
  return chainPems.some((pem) => mentionsRussianTrustedCa(pem));
}

function parseMode(input: unknown): RuCertsMode | null {
  if (input === 'oasis' || input === 'system') {
    return input;
  }
  if (input && typeof input === 'object' && 'mode' in input) {
    const value = (input as { mode?: unknown }).mode;
    if (value === 'oasis' || value === 'system') {
      return value;
    }
  }
  return null;
}

function parseConfirmedFlag(input: unknown): boolean {
  if (input === true) {
    return true;
  }
  if (input && typeof input === 'object' && 'confirmed' in input) {
    return (input as { confirmed?: unknown }).confirmed === true;
  }
  return false;
}

interface RawStoreEntry {
  Store?: string;
  Subject?: string;
  Thumbprint?: string;
}

export async function checkWindowsCertStore(
  targetThumbprints: string[] = [],
): Promise<CertStoreStatus> {
  if (process.platform !== 'win32') {
    return {
      present: false,
      currentUserRoot: false,
      localMachineRoot: false,
      matchedSubjects: [],
      matchedThumbprints: [],
    };
  }

  const normalizedTargets = targetThumbprints.map(normalizeThumbprint).filter(Boolean);
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
    `$targets = @(${normalizedTargets.map((t) => `'${t}'`).join(',')})`,
    '$found = @()',
    'foreach ($store in @("CurrentUser", "LocalMachine")) {',
    '  $path = "Cert:\\$store\\Root"',
    '  if (Test-Path $path) {',
    '    Get-ChildItem -Path $path -ErrorAction SilentlyContinue | ForEach-Object {',
    '      $tp = ($_.Thumbprint -replace "[^A-Fa-f0-9]","").ToUpperInvariant()',
    '      $subj = [string]$_.Subject',
    '      if (($targets -contains $tp) -or ($subj -match "Russian Trusted (Root|Sub) CA") -or ($subj -match "Ministry of Digital Development")) {',
    '        $found += [pscustomobject]@{ Store = $store; Subject = $subj; Thumbprint = $tp }',
    '      }',
    '    }',
    '  }',
    '}',
    '$found | ConvertTo-Json -Compress',
  ].join('; ');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 6000, windowsHide: true, encoding: 'utf8' },
    );

    const trimmed = stdout.trim();
    if (!trimmed) {
      return {
        present: false,
        currentUserRoot: false,
        localMachineRoot: false,
        matchedSubjects: [],
        matchedThumbprints: [],
      };
    }

    const parsed = JSON.parse(trimmed) as RawStoreEntry | RawStoreEntry[];
    const entries = Array.isArray(parsed) ? parsed : [parsed];

    let currentUserRoot = false;
    let localMachineRoot = false;
    const subjects = new Set<string>();
    const thumbprints = new Set<string>();

    for (const entry of entries) {
      if (entry.Store === 'CurrentUser') {
        currentUserRoot = true;
      }
      if (entry.Store === 'LocalMachine') {
        localMachineRoot = true;
      }
      if (entry.Subject) {
        subjects.add(entry.Subject);
      }
      if (entry.Thumbprint) {
        thumbprints.add(normalizeThumbprint(entry.Thumbprint));
      }
    }

    return {
      present: currentUserRoot || localMachineRoot,
      currentUserRoot,
      localMachineRoot,
      matchedSubjects: Array.from(subjects),
      matchedThumbprints: Array.from(thumbprints),
    };
  } catch (err) {
    return {
      present: false,
      currentUserRoot: false,
      localMachineRoot: false,
      matchedSubjects: [],
      matchedThumbprints: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function probeSingleSite(
  rawUrl: string,
  caBundle: string[],
  timeoutMs = 8000,
): Promise<SiteProbeResult> {
  return new Promise((resolve) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      resolve({
        url: rawUrl,
        hostname: rawUrl,
        ok: false,
        latencyMs: 0,
        authorized: false,
        error: 'Некорректный URL',
      });
      return;
    }

    const startedAt = Date.now();
    let settled = false;

    const finish = (result: SiteProbeResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(result);
    };

    const agent = new https.Agent({
      ca: caBundle,
      keepAlive: false,
      rejectUnauthorized: true,
    });

    const req = https.request(
      parsedUrl,
      {
        method: 'GET',
        agent,
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'OasisBrowser-CertDiag/0.1',
          Accept: 'text/html,*/*;q=0.8',
        },
      },
      (res) => {
        const latencyMs = Date.now() - startedAt;
        const tlsSocket = res.socket as tls.TLSSocket | undefined;
        const authorized = Boolean(tlsSocket && tlsSocket.authorized);
        let issuer: string | undefined;
        let subject: string | undefined;

        if (tlsSocket && typeof tlsSocket.getPeerCertificate === 'function') {
          const peer = tlsSocket.getPeerCertificate(false);
          if (peer && peer.issuer && typeof peer.issuer.CN === 'string') {
            issuer = peer.issuer.CN;
          }
          if (peer && peer.subject && typeof peer.subject.CN === 'string') {
            subject = peer.subject.CN;
          }
        }

        const statusCode = res.statusCode;
        res.destroy();
        agent.destroy();

        finish({
          url: rawUrl,
          hostname: parsedUrl.hostname,
          ok: authorized,
          statusCode,
          latencyMs,
          authorized,
          issuer,
          subject,
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Таймаут соединения (${timeoutMs} мс)`));
    });

    req.on('error', (err) => {
      agent.destroy();
      finish({
        url: rawUrl,
        hostname: parsedUrl.hostname,
        ok: false,
        latencyMs: Date.now() - startedAt,
        authorized: false,
        error: err.message,
      });
    });

    req.end();
  });
}

export async function probeRussianSites(
  certs: Pick<LoadedRussianCerts, 'rootPem' | 'subPem'>,
  urls: readonly string[] = DEFAULT_PROBE_URLS,
): Promise<SiteProbeResult[]> {
  const caBundle = [...tls.rootCertificates, certs.rootPem, certs.subPem];
  return Promise.all(urls.map((url) => probeSingleSite(url, caBundle)));
}

export async function installRussianCertsCurrentUser(
  certsDir: string,
  confirmed: boolean,
): Promise<InstallCertResult> {
  if (confirmed !== true) {
    return {
      ok: false,
      cancelled: true,
      message: 'Установка отменена: требуется явное подтверждение пользователя.',
    };
  }

  if (process.platform !== 'win32') {
    return {
      ok: false,
      message: 'Установка в хранилище Windows доступна только в Windows.',
    };
  }

  const resolvedDir = resolveCertsDir(certsDir);
  const rootPath = path.join(resolvedDir, RUSSIAN_ROOT_CA_FILE);
  const subPath = path.join(resolvedDir, RUSSIAN_SUB_CA_FILE);

  try {
    const rootOut = await execFileAsync(
      'certutil.exe',
      ['-user', '-addstore', 'Root', rootPath],
      { timeout: 15000, windowsHide: true, encoding: 'utf8' },
    );

    const subOut = await execFileAsync(
      'certutil.exe',
      ['-user', '-addstore', 'CA', subPath],
      { timeout: 15000, windowsHide: true, encoding: 'utf8' },
    );

    return {
      ok: true,
      message: 'Сертификаты НУЦ Минцифры РФ установлены в хранилище текущего пользователя Windows.',
      output: [rootOut.stdout, subOut.stdout].filter(Boolean).join('\n').trim(),
    };
  } catch (err) {
    return {
      ok: false,
      message: 'Не удалось установить сертификаты в хранилище текущего пользователя Windows.',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function createCertificateVerifyHandler(trustedCas: X509Certificate[]) {
  return (
    request: ElectronVerifyRequestLike,
    callback: (verificationResult: number) => void,
  ): void => {
    // If Chromium system verification already succeeded, defer to Chromium's OK result.
    if (request.errorCode === 0) {
      callback(CHROMIUM_USE_DEFAULT_RESULT);
      return;
    }

    const rawChain = collectCertificateChainPems(request.certificate);
    const validatedChain = collectCertificateChainPems(request.validatedCertificate);
    const candidateChains =
      validatedChain.length > 0 && validatedChain.join('\n') !== rawChain.join('\n')
        ? [rawChain, validatedChain]
        : [rawChain];

    let claimsRussian = false;
    for (const chain of candidateChains) {
      if (chain.length === 0) {
        continue;
      }
      if (requestClaimsRussianCa(request, chain)) {
        claimsRussian = true;
      }
      const check = verifyRussianCertChain(chain, request.hostname, trustedCas);
      if (check.valid) {
        callback(0);
        return;
      }
    }

    if (claimsRussian) {
      // Explicitly reject invalid/expired/mismatched/forged Russian Trusted CA certificates.
      callback(CHROMIUM_ERR_CERT_AUTHORITY_INVALID);
      return;
    }

    // Preserve Chromium's original verification failure for all unrelated certificates.
    callback(CHROMIUM_USE_DEFAULT_RESULT);
  };
}

export function createRuCertsModule(deps: RuCertsDeps): IOasisModule {
  let active = false;
  let mode: RuCertsMode = 'oasis';
  let loadedCerts: LoadedRussianCerts | null = null;
  let lastError: string | undefined;

  const resolvedDir = resolveCertsDir(deps.certsDir);

  const applyVerifyProc = (): void => {
    const session = getElectronSession(deps.tabs);
    if (!session) {
      return;
    }
    if (!active || mode !== 'oasis' || !loadedCerts) {
      session.setCertificateVerifyProc(null);
      return;
    }
    session.setCertificateVerifyProc(createCertificateVerifyHandler(loadedCerts.certificates));
  };

  const buildStatusPayload = async (): Promise<RuCertsStatusPayload> => {
    const thumbprints = loadedCerts
      ? loadedCerts.certificates.map((cert) => cert.fingerprint)
      : [];
    const store = await checkWindowsCertStore(thumbprints);
    const rootCert = loadedCerts?.rootCertificates[0];
    const subCert = loadedCerts?.subCertificates[0];

    return {
      mode,
      certsLoaded: Boolean(loadedCerts),
      certsDir: loadedCerts?.certsDir ?? resolvedDir,
      rootFingerprint256: rootCert?.fingerprint256,
      subFingerprint256: subCert?.fingerprint256,
      rootValidTo: rootCert?.validTo,
      subValidTo: subCert?.validTo,
      store,
      lastError,
    };
  };

  const cleanup = (): void => {
    active = false;
    const session = getElectronSession(deps.tabs);
    if (session) {
      session.setCertificateVerifyProc(null);
    }
  };

  return {
    id: 'ru-certs',
    title: 'Сертификаты НУЦ Минцифры РФ',
    description:
      'Изолированная криптографическая проверка цепочки НУЦ Минцифры РФ внутри Оазиса, диагностика Госуслуг/банков и опциональная установка в Windows.',
    defaultEnabled: true,

    async activate(ctx: OasisModuleContext): Promise<void> {
      active = true;
      mode = ctx.getSetting<RuCertsMode>(RU_CERTS_MODE_SETTING_KEY, 'oasis') === 'system'
        ? 'system'
        : 'oasis';

      try {
        loadedCerts = loadRussianCertsFromDir(deps.certsDir);
        lastError = undefined;
      } catch (err) {
        loadedCerts = null;
        lastError = err instanceof Error ? err.message : String(err);
      }

      applyVerifyProc();

      ctx.registerIpcHandle(OASIS_IPC.ruCerts.checkStatus, async () => buildStatusPayload());

      ctx.registerIpcHandle(OASIS_IPC.ruCerts.checkSites, async (urls?: unknown) => {
        if (!loadedCerts) {
          return {
            ok: false,
            error: lastError ?? 'Зашитые сертификаты НУЦ Минцифры РФ не загружены',
            results: [] as SiteProbeResult[],
          };
        }
        const safeUrls =
          Array.isArray(urls) && urls.every((u) => typeof u === 'string' && u.startsWith('https://'))
            ? (urls as string[])
            : DEFAULT_PROBE_URLS;
        const results = await probeRussianSites(loadedCerts, safeUrls);
        return { ok: true, results };
      });

      ctx.registerIpcHandle(OASIS_IPC.ruCerts.installCurrentUser, async (payload: unknown) => {
        const confirmed = parseConfirmedFlag(payload);
        const installResult = await installRussianCertsCurrentUser(
          loadedCerts?.certsDir ?? resolvedDir,
          confirmed,
        );
        const status = await buildStatusPayload();
        return { ...installResult, status };
      });

      ctx.registerIpcHandle(OASIS_IPC.ruCerts.setMode, async (payload: unknown) => {
        const nextMode = parseMode(payload);
        if (!nextMode) {
          throw new Error('Некорректный режим проверки сертификатов (ожидается "oasis" или "system")');
        }
        mode = nextMode;
        ctx.setSetting<RuCertsMode>(RU_CERTS_MODE_SETTING_KEY, nextMode);
        applyVerifyProc();
        return buildStatusPayload();
      });

      ctx.registerDisposable({
        dispose(): void {
          cleanup();
        },
      });
    },

    async deactivate(): Promise<void> {
      cleanup();
    },

    getStatus(): ModuleStatus {
      if (!active) {
        return {
          id: 'ru-certs',
          enabled: false,
          active: false,
          summary: 'Отключён',
        };
      }

      if (lastError) {
        return {
          id: 'ru-certs',
          enabled: true,
          active: true,
          summary: 'Ошибка загрузки сертификатов',
          error: lastError,
        };
      }

      const rootLabel = loadedCerts?.rootCertificates[0]
        ? extractCommonName(loadedCerts.rootCertificates[0].subject) ?? 'НУЦ Минцифры'
        : 'НУЦ Минцифры';

      return {
        id: 'ru-certs',
        enabled: true,
        active: true,
        summary:
          mode === 'oasis'
            ? `Изолированно (${rootLabel})`
            : 'Системное хранилище Windows',
      };
    },
  };
}
