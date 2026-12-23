import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { generatePacScript } from '../src/modules/bypass/pac-generator.ts';
import {
  DEFAULT_LAN_EXCLUSIONS,
  classifyNetworkAdapters,
} from '../src/modules/bypass/vpn-detector.ts';
import {
  createCertificateVerifyHandler,
  installRussianCertsCurrentUser,
} from '../src/modules/ru-certs/index.ts';
import {
  loadRussianCertsFromDir,
  verifyRussianCertChain,
} from '../src/modules/ru-certs/x509-verifier.ts';

function derLength(len: number): Buffer {
  if (len < 0x80) {
    return Buffer.from([len]);
  }
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSeq(items: Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(items));
}

function derSet(items: Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(items));
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map((p) => Number.parseInt(p, 10));
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let val = parts[i];
    const enc: number[] = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      enc.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...enc);
  }
  return derTlv(0x06, Buffer.from(out));
}

function derInt(value: Buffer): Buffer {
  let buf = value;
  if (buf.length === 0) {
    buf = Buffer.from([0]);
  }
  if ((buf[0] & 0x80) !== 0) {
    buf = Buffer.concat([Buffer.from([0]), buf]);
  }
  return derTlv(0x02, buf);
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return derTlv(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derName(cn: string): Buffer {
  const atv = derSeq([derOid('2.5.4.3'), derTlv(0x0c, Buffer.from(cn, 'utf8'))]);
  return derSeq([derSet([atv])]);
}

function derToPem(der: Buffer): string {
  const b64 = der.toString('base64').match(/.{1,64}/g)?.join('\n') ?? '';
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}

function createTestCertPem(options: {
  commonName: string;
  issuerCn?: string;
  sanDns?: string[];
  isCa: boolean;
  notBefore: Date;
  notAfter: Date;
  subjectKeyPair: { publicKey: crypto.KeyObject; privateKey: crypto.KeyObject };
  issuerPrivateKey: crypto.KeyObject;
}): string {
  const sha256WithRsaAlg = derSeq([derOid('1.2.840.113549.1.1.11'), derTlv(0x05, Buffer.alloc(0))]);
  const serial = derInt(crypto.randomBytes(8));
  const spki = options.subjectKeyPair.publicKey.export({ format: 'der', type: 'spki' });

  const exts: Buffer[] = [];
  if (options.isCa) {
    // BasicConstraints: critical, CA:TRUE
    const bcVal = derSeq([derTlv(0x01, Buffer.from([0xff]))]);
    exts.push(derSeq([derOid('2.5.29.19'), derTlv(0x01, Buffer.from([0xff])), derTlv(0x04, bcVal)]));
  }
  if (options.sanDns && options.sanDns.length > 0) {
    const sanVal = derSeq(
      options.sanDns.map((dns) => derTlv(0x82, Buffer.from(dns, 'ascii'))),
    );
    exts.push(derSeq([derOid('2.5.29.17'), derTlv(0x04, sanVal)]));
  }

  const tbsItems: Buffer[] = [
    derTlv(0xa0, derInt(Buffer.from([2]))), // v3
    serial,
    sha256WithRsaAlg,
    derName(options.issuerCn ?? options.commonName),
    derSeq([derUtcTime(options.notBefore), derUtcTime(options.notAfter)]),
    derName(options.commonName),
    spki,
  ];
  if (exts.length > 0) {
    tbsItems.push(derTlv(0xa3, derSeq(exts)));
  }

  const tbs = derSeq(tbsItems);
  const sig = crypto.sign('sha256', tbs, options.issuerPrivateKey);
  const certDer = derSeq([
    tbs,
    sha256WithRsaAlg,
    derTlv(0x03, Buffer.concat([Buffer.from([0]), sig])),
  ]);
  return derToPem(certDer);
}

function evaluatePac(pacScript: string, url: string, host: string): string {
  const sandbox: { FindProxyForURL?: (u: string, h: string) => string } = {};
  vm.runInNewContext(pacScript, sandbox, { timeout: 1000 });
  const fn = sandbox.FindProxyForURL;
  if (typeof fn !== 'function') {
    assert.fail('Expected FindProxyForURL function in PAC script');
  }
  return fn(url, host);
}

describe('VPN adapter classifier', () => {
  it('ignores Radmin VPN alone as a LAN adapter', () => {
    const result = classifyNetworkAdapters(
      [
        {
          name: 'Radmin VPN',
          description: 'Famatech Radmin VPN Ethernet Adapter',
          status: 'Up',
        },
        {
          name: 'Ethernet',
          description: 'Realtek PCIe GbE Family Controller',
          status: 'Up',
        },
      ],
      DEFAULT_LAN_EXCLUSIONS,
      false,
    );

    assert.equal(result.vpnActive, false);
    assert.equal(result.bypassPaused, false);
    assert.deepEqual(result.ignoredLanAdapters, ['Radmin VPN']);
    assert.equal(result.activeAdapter, undefined);
  });

  it('detects StealthSurf-A001 alongside Radmin VPN and pauses bypass', () => {
    const result = classifyNetworkAdapters(
      [
        {
          name: 'Radmin VPN',
          description: 'Famatech Radmin VPN Ethernet Adapter',
          status: 'Up',
        },
        {
          name: 'StealthSurf-A001',
          description: 'Wintun Tunnel',
          status: 'Up',
        },
      ],
      DEFAULT_LAN_EXCLUSIONS,
      false,
    );

    assert.equal(result.vpnActive, true);
    assert.equal(result.activeAdapter, 'StealthSurf-A001');
    assert.equal(result.adapterKind, 'wintun');
    assert.equal(result.bypassPaused, true);
    assert.deepEqual(result.ignoredLanAdapters, ['Radmin VPN']);
    assert.match(result.statusMessage, /Обход на паузе/);
    assert.match(result.statusMessage, /StealthSurf-A001/);
  });

  it('ignores disconnected TAP-Windows adapters', () => {
    const result = classifyNetworkAdapters(
      [
        {
          name: 'porthole0',
          description: 'TAP-Windows Adapter V9',
          status: 'Disconnected',
        },
      ],
      DEFAULT_LAN_EXCLUSIONS,
      false,
    );

    assert.equal(result.vpnActive, false);
    assert.equal(result.bypassPaused, false);
    assert.equal(result.activeAdapter, undefined);
  });

  it('ignores Hamachi and ZeroTier LAN adapters and detects active system VPN proxy', () => {
    const lanOnly = classifyNetworkAdapters(
      [
        { name: 'Hamachi', description: 'LogMeIn Hamachi Virtual Ethernet Adapter', status: 'Up' },
        { name: 'ZeroTier One', description: 'ZeroTier Virtual Port', status: 'Up' },
      ],
      DEFAULT_LAN_EXCLUSIONS,
      false,
    );
    assert.equal(lanOnly.vpnActive, false);
    assert.deepEqual(lanOnly.ignoredLanAdapters, ['Hamachi', 'ZeroTier One']);

    const withProxy = classifyNetworkAdapters([], DEFAULT_LAN_EXCLUSIONS, true, '127.0.0.1:10809');
    assert.equal(withProxy.vpnActive, true);
    assert.equal(withProxy.adapterKind, 'proxy');
    assert.equal(withProxy.bypassPaused, true);
  });
});

describe('PAC routing generator', () => {
  it('routes Russian domains, banks, and local addresses DIRECT while proxying target domains', () => {
    const pac = generatePacScript('socks5://127.0.0.1:1080', [
      'youtube.com',
      'discord.com',
      'gosuslugi.ru', // Must remain DIRECT despite being listed!
      'test.ru',
    ]);

    assert.equal(evaluatePac(pac, 'https://www.gosuslugi.ru/', 'www.gosuslugi.ru'), 'DIRECT');
    assert.equal(evaluatePac(pac, 'https://gosuslugi.ru/', 'gosuslugi.ru'), 'DIRECT');
    assert.equal(evaluatePac(pac, 'https://www.sberbank.ru/', 'www.sberbank.ru'), 'DIRECT');
    assert.equal(evaluatePac(pac, 'https://test.ru/', 'test.ru'), 'DIRECT');
    assert.equal(evaluatePac(pac, 'https://пример.рф/', 'пример.рф'), 'DIRECT');
    assert.equal(
      evaluatePac(pac, 'https://xn--e1afmkfd.xn--p1ai/', 'xn--e1afmkfd.xn--p1ai'),
      'DIRECT',
    );
    assert.equal(evaluatePac(pac, 'http://localhost:3000/', 'localhost'), 'DIRECT');
    assert.equal(evaluatePac(pac, 'http://127.0.0.1:8080/', '127.0.0.1'), 'DIRECT');
    assert.equal(evaluatePac(pac, 'http://192.168.1.10/', '192.168.1.10'), 'DIRECT');

    assert.equal(evaluatePac(pac, 'https://youtube.com/', 'youtube.com'), 'SOCKS5 127.0.0.1:1080');
    assert.equal(
      evaluatePac(pac, 'https://sub.discord.com/api', 'sub.discord.com'),
      'SOCKS5 127.0.0.1:1080',
    );
    assert.equal(evaluatePac(pac, 'https://example.org/', 'example.org'), 'DIRECT');
  });

  it('supports HTTP PROXY directive format', () => {
    const pac = generatePacScript('http://127.0.0.1:8080', ['x.com']);
    assert.equal(evaluatePac(pac, 'https://x.com/', 'x.com'), 'PROXY 127.0.0.1:8080');
  });
});

describe('Russian Trusted CA X.509 verifier', () => {
  const certsDir = path.resolve(process.cwd(), 'resources', 'certs');

  it('loads real Russian Trusted Root CA & Sub CA and verifies Sub CA cryptographic signature', () => {
    const loaded = loadRussianCertsFromDir(certsDir);
    assert.equal(loaded.rootCertificates.length >= 1, true);
    assert.equal(loaded.subCertificates.length >= 1, true);

    const root = loaded.rootCertificates[0];
    const sub = loaded.subCertificates[0];

    assert.equal(root.ca, true);
    assert.equal(sub.ca, true);
    assert.equal(root.verify(root.publicKey), true);
    assert.equal(sub.checkIssued(root), true);
    assert.equal(sub.verify(root.publicKey), true);
  });

  it('rejects forged/self-signed certificates against real Russian Trusted CAs', () => {
    const loaded = loadRussianCertsFromDir(certsDir);
    const fakeKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const now = new Date('2026-12-23T06:00:00Z');
    const notBefore = new Date('2026-01-01T00:00:00Z');
    const notAfter = new Date('2027-12-31T00:00:00Z');

    const fakeSelfSigned = createTestCertPem({
      commonName: 'www.gosuslugi.ru',
      sanDns: ['www.gosuslugi.ru'],
      isCa: false,
      notBefore,
      notAfter,
      subjectKeyPair: fakeKey,
      issuerPrivateKey: fakeKey.privateKey,
    });

    const result = verifyRussianCertChain(
      [fakeSelfSigned],
      'www.gosuslugi.ru',
      loaded.certificates,
      now,
    );
    assert.equal(result.valid, false);

    // Ensure Electron certificate verify handler rejects spoofed Russian CA certs with -202 (never blind 0).
    const fakeRussianClaim = createTestCertPem({
      commonName: 'www.gosuslugi.ru',
      issuerCn: 'Russian Trusted Sub CA',
      sanDns: ['www.gosuslugi.ru'],
      isCa: false,
      notBefore,
      notAfter,
      subjectKeyPair: fakeKey,
      issuerPrivateKey: fakeKey.privateKey,
    });

    const handler = createCertificateVerifyHandler(loaded.certificates);
    let callbackCode: number | undefined;
    handler(
      {
        hostname: 'www.gosuslugi.ru',
        errorCode: -202,
        certificate: { data: fakeRussianClaim, issuerName: 'Russian Trusted Sub CA' },
      },
      (code) => {
        callbackCode = code;
      },
    );
    assert.equal(callbackCode, -202);
  });

  it('validates real chain, rejects wrong host, expired cert, and cycles', () => {
    const rootKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const subKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const leafKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

    const notBefore = new Date('2026-01-01T00:00:00Z');
    const notAfter = new Date('2027-12-31T00:00:00Z');
    const validNow = new Date('2026-12-23T06:00:00Z');
    const expiredNow = new Date('2028-06-01T00:00:00Z');

    const rootPem = createTestCertPem({
      commonName: 'Test Root CA',
      isCa: true,
      notBefore,
      notAfter,
      subjectKeyPair: rootKey,
      issuerPrivateKey: rootKey.privateKey,
    });
    const subPem = createTestCertPem({
      commonName: 'Test Sub CA',
      issuerCn: 'Test Root CA',
      isCa: true,
      notBefore,
      notAfter,
      subjectKeyPair: subKey,
      issuerPrivateKey: rootKey.privateKey,
    });
    const leafPem = createTestCertPem({
      commonName: 'www.sberbank.ru',
      issuerCn: 'Test Sub CA',
      sanDns: ['www.sberbank.ru', '*.sberbank.ru'],
      isCa: false,
      notBefore,
      notAfter,
      subjectKeyPair: leafKey,
      issuerPrivateKey: subKey.privateKey,
    });

    const rootCert = new crypto.X509Certificate(rootPem);

    // Valid full chain
    const ok = verifyRussianCertChain([leafPem, subPem], 'www.sberbank.ru', [rootCert], validNow);
    assert.equal(ok.valid, true);
    assert.equal(ok.matchedRoot, 'Test Root CA');

    // Mismatched hostname
    const badHost = verifyRussianCertChain([leafPem, subPem], 'evil.example', [rootCert], validNow);
    assert.equal(badHost.valid, false);

    // Expired cert
    const expired = verifyRussianCertChain([leafPem, subPem], 'www.sberbank.ru', [rootCert], expiredNow);
    assert.equal(expired.valid, false);

    // Cycle protection without trusted anchor
    const cycAKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const cycBKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const cycA = createTestCertPem({
      commonName: 'Cycle A',
      issuerCn: 'Cycle B',
      isCa: true,
      notBefore,
      notAfter,
      subjectKeyPair: cycAKey,
      issuerPrivateKey: cycBKey.privateKey,
    });
    const cycB = createTestCertPem({
      commonName: 'Cycle B',
      issuerCn: 'Cycle A',
      isCa: true,
      notBefore,
      notAfter,
      subjectKeyPair: cycBKey,
      issuerPrivateKey: cycAKey.privateKey,
    });
    const cycLeaf = createTestCertPem({
      commonName: 'cycle.test',
      issuerCn: 'Cycle A',
      sanDns: ['cycle.test'],
      isCa: false,
      notBefore,
      notAfter,
      subjectKeyPair: leafKey,
      issuerPrivateKey: cycAKey.privateKey,
    });

    const cycleResult = verifyRussianCertChain([cycLeaf, cycA, cycB], 'cycle.test', [rootCert], validNow);
    assert.equal(cycleResult.valid, false);
  });

  it('refuses Windows CurrentUser Root installation without explicit confirmed === true', async () => {
    const res = await installRussianCertsCurrentUser(certsDir, false);
    assert.equal(res.ok, false);
    assert.equal(res.cancelled, true);
  });
});
