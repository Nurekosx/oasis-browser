import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isDefaultLocalProxy,
  parseDpiListenAddress,
  resolveBypassRouting,
} from '../src/modules/bypass/routing.ts';
import type { BypassConfig } from '../src/modules/bypass/routing.ts';

function config(overrides: Partial<BypassConfig> = {}): BypassConfig {
  return {
    mode: 'auto',
    proxyUrl: 'socks5://127.0.0.1:1080',
    targetDomains: ['youtube.com', 'discord.com'],
    dohUrl: '',
    dpiBinaryPath: '',
    dpiArgs: ['-i', '127.0.0.1', '-p', '1080'],
    ...overrides,
  };
}

describe('bypass routing', () => {
  it('does not install a PAC when there is no DPI binary and no explicit proxy', () => {
    const routing = resolveBypassRouting(config(), { vpnActive: false });

    assert.equal(routing.pause, false);
    assert.equal(routing.reason, 'unconfigured');
    assert.equal(routing.proxyUrl, null);
    assert.equal(routing.startDpi, false);
    assert.equal(routing.effectiveRouting, 'system');
    assert.equal(routing.proxyConfigured, false);
  });

  it('starts the DPI helper and routes to the port from its arguments', () => {
    const routing = resolveBypassRouting(
      config({
        dpiBinaryPath: 'C:\\Tools\\ciadpi.exe',
        dpiArgs: ['-i', '127.0.0.1', '-p', '11080'],
      }),
      { vpnActive: false },
    );

    assert.equal(routing.reason, 'dpi');
    assert.equal(routing.startDpi, true);
    assert.equal(routing.proxyUrl, 'socks5://127.0.0.1:11080');
    assert.equal(routing.proxyConfigured, true);
  });

  it('routes through an explicit non-default proxy without starting a helper', () => {
    const routing = resolveBypassRouting(config({ proxyUrl: 'socks5://127.0.0.1:1081' }), {
      vpnActive: false,
    });

    assert.equal(routing.reason, 'proxy');
    assert.equal(routing.startDpi, false);
    assert.equal(routing.proxyUrl, 'socks5://127.0.0.1:1081');
    assert.equal(routing.proxyConfigured, true);
  });

  it('pauses and clears the proxy when a VPN is active', () => {
    const routing = resolveBypassRouting(
      config({ dpiBinaryPath: 'C:\\Tools\\ciadpi.exe', proxyUrl: 'socks5://127.0.0.1:1081' }),
      { vpnActive: true },
    );

    assert.equal(routing.pause, true);
    assert.equal(routing.reason, 'vpn');
    assert.equal(routing.startDpi, false);
    assert.equal(routing.proxyUrl, null);
    assert.equal(routing.proxyConfigured, false);
  });

  it('uses DIRECT in explicit direct mode even with a DPI binary configured', () => {
    const routing = resolveBypassRouting(
      config({ mode: 'direct', dpiBinaryPath: 'C:\\Tools\\ciadpi.exe' }),
      { vpnActive: false },
    );

    assert.equal(routing.pause, false);
    assert.equal(routing.reason, 'direct');
    assert.equal(routing.effectiveRouting, 'direct');
    assert.equal(routing.proxyUrl, null);
    assert.equal(routing.startDpi, false);
  });

  it('derives the helper listen address from common flags', () => {
    assert.equal(parseDpiListenAddress(['-i', '127.0.0.1', '-p', '1080']), 'socks5://127.0.0.1:1080');
    assert.equal(parseDpiListenAddress(['--listen=0.0.0.0', '--port=1234']), 'socks5://127.0.0.1:1234');
    assert.equal(parseDpiListenAddress(['--listen', '::1', '--port', '2300']), 'socks5://::1:2300');
    assert.equal(parseDpiListenAddress([]), 'socks5://127.0.0.1:1080');
  });

  it('treats only the default local SOCKS port as unconfigured', () => {
    assert.equal(isDefaultLocalProxy('socks5://127.0.0.1:1080'), true);
    assert.equal(isDefaultLocalProxy('socks5h://localhost:1080'), true);
    assert.equal(isDefaultLocalProxy('socks5://127.0.0.1:1081'), false);
    assert.equal(isDefaultLocalProxy('http://127.0.0.1:1080'), false);
    assert.equal(isDefaultLocalProxy(''), false);
  });
});
