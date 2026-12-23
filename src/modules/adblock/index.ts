import type { ITabController } from '../../shared/host-contracts.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';

export const DEFAULT_ADBLOCK_DOMAINS: readonly string[] = Object.freeze([
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'pagead2.googlesyndication.com',
  'an.yandex.ru',
  'mc.yandex.ru',
  'ad.mail.ru',
  'ads.vk.com',
  'taboola.com',
  'outbrain.com',
  'criteo.com',
  'adnxs.com',
  'pubmatic.com',
  'scorecardresearch.com',
  'hotjar.com',
]);

interface ElectronBeforeRequestDetails {
  url: string;
  resourceType?: string;
  referrer?: string;
  webContents?: {
    isDestroyed?: () => boolean;
    getURL?: () => string;
  };
}

interface ElectronWebRequestSessionLike {
  webRequest?: {
    onBeforeRequest(
      listener:
        | ((
            details: ElectronBeforeRequestDetails,
            callback: (response: { cancel?: boolean }) => void,
          ) => void)
        | null,
    ): void;
  };
}

export interface AdblockModuleDeps {
  tabs: ITabController;
  extraDomains?: readonly string[];
}

function normalizeHost(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return '';
  }

  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.toLowerCase();
    }
    return new URL(`https://${trimmed.replace(/^\*\./, '').replace(/^\.+/, '')}`).hostname.toLowerCase();
  } catch {
    return trimmed
      .replace(/^\*\./, '')
      .replace(/^\.+/, '')
      .split('/')[0]
      .split(':')[0]
      .trim();
  }
}

function extractHostnameFromUrl(rawUrl: string | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return '';
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.hostname.toLowerCase();
  } catch {
    return '';
  }
}

function hostMatchesDomain(host: string, domain: string): boolean {
  if (!host || !domain) {
    return false;
  }
  return host === domain || host.endsWith(`.${domain}`);
}

function isWhitelisted(host: string, whitelist: readonly string[]): boolean {
  if (!host || whitelist.length === 0) {
    return false;
  }
  for (const rawEntry of whitelist) {
    const entry = normalizeHost(rawEntry);
    if (entry && hostMatchesDomain(host, entry)) {
      return true;
    }
  }
  return false;
}

function getWebRequestSession(tabs: ITabController): ElectronWebRequestSessionLike | null {
  const session = tabs.getSession() as ElectronWebRequestSessionLike | null | undefined;
  if (!session?.webRequest || typeof session.webRequest.onBeforeRequest !== 'function') {
    return null;
  }
  return session;
}

export function createAdblockModule(deps: AdblockModuleDeps): IOasisModule {
  const blockedDomains = Array.from(
    new Set([
      ...DEFAULT_ADBLOCK_DOMAINS,
      ...(deps.extraDomains ?? []).map(normalizeHost).filter(Boolean),
    ]),
  );

  let active = false;
  let blockedCount = 0;
  let moduleCtx: OasisModuleContext | null = null;

  const isRequestBlocked = (details: ElectronBeforeRequestDetails): boolean => {
    if (!active) {
      return false;
    }
    if (details.resourceType === 'mainFrame') {
      return false;
    }

    const requestHost = extractHostnameFromUrl(details.url);
    if (!requestHost) {
      return false;
    }

    const matchesFilter = blockedDomains.some((domain) => hostMatchesDomain(requestHost, domain));
    if (!matchesFilter) {
      return false;
    }

    const rawWhitelist = moduleCtx?.getSetting<unknown>('adblockWhitelist', []);
    const whitelist = Array.isArray(rawWhitelist)
      ? rawWhitelist.filter((item): item is string => typeof item === 'string')
      : [];

    if (whitelist.length > 0) {
      const referrerHost = extractHostnameFromUrl(details.referrer);
      if (isWhitelisted(referrerHost, whitelist)) {
        return false;
      }

      const wc = details.webContents;
      if (wc && typeof wc.getURL === 'function' && (!wc.isDestroyed || !wc.isDestroyed())) {
        const pageHost = extractHostnameFromUrl(wc.getURL());
        if (isWhitelisted(pageHost, whitelist)) {
          return false;
        }
      }
    }

    return true;
  };

  const cleanup = (): void => {
    active = false;
    const session = getWebRequestSession(deps.tabs);
    if (session?.webRequest) {
      session.webRequest.onBeforeRequest(null);
    }
    moduleCtx = null;
  };

  return {
    id: 'adblock',
    title: 'Блокировщик рекламы и трекеров',
    description:
      'Лёгкий сетевой фильтр рекламных и аналитических доменов с поддержкой белого списка и полным снятием перехватчика при отключении.',
    defaultEnabled: true,

    async activate(ctx: OasisModuleContext): Promise<void> {
      active = true;
      blockedCount = 0;
      moduleCtx = ctx;

      const session = getWebRequestSession(deps.tabs);
      if (session?.webRequest) {
        session.webRequest.onBeforeRequest((details, callback) => {
          if (isRequestBlocked(details)) {
            blockedCount += 1;
            callback({ cancel: true });
            return;
          }
          callback({ cancel: false });
        });
      }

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
      return {
        id: 'adblock',
        enabled: active,
        active,
        summary: active
          ? blockedCount > 0
            ? `Активен · заблокировано: ${blockedCount}`
            : `Активен · ${blockedDomains.length} правил`
          : 'Отключён',
      };
    },
  };
}
