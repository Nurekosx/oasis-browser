import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import {
  BrowserImportService,
  decryptAesGcmPayload,
  listChromiumProfiles,
  parseChromiumBookmarks,
  parseCsvPasswords,
  webkitMicrosToMs,
} from '../src/main/browser-import.ts';
import { buildDefaultBrowserRegistryEntries, buildLaunchCommand } from '../src/main/default-browser-registry.ts';
import { extractLaunchUrl } from '../src/main/launch-args.ts';
import { SettingsStore } from '../src/main/storage.ts';
import { VaultService } from '../src/modules/password-vault/index.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function msToWebkitMicros(ms: number): number {
  return (ms + 11644473600000) * 1000;
}

function encryptV10(plain: string, key: Buffer): Buffer {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('v10', 'ascii'), nonce, ciphertext, tag]);
}

function createFakeChromiumProfile(
  root: string,
  options: { password?: string; v20?: boolean } = {},
): { userDataDir: string; profilePath: string; key: Buffer; sentinel: Buffer } {
  const userDataDir = path.join(root, 'User Data');
  const profilePath = path.join(userDataDir, 'Default');
  fs.mkdirSync(profilePath, { recursive: true });

  const bookmarks = {
    roots: {
      bookmark_bar: {
        children: [
          { type: 'url', name: 'Example', url: 'https://example.com/' },
          {
            type: 'folder',
            name: 'Папка',
            children: [
              { type: 'url', name: 'Habr', url: 'https://habr.com/ru/' },
              { type: 'url', name: 'JS', url: 'javascript:alert(1)' },
            ],
          },
        ],
      },
      other: { children: [{ type: 'url', name: 'Яндекс', url: 'https://ya.ru/' }] },
      synced: { children: [] },
    },
  };
  fs.writeFileSync(path.join(profilePath, 'Bookmarks'), JSON.stringify(bookmarks), 'utf8');

  const history = new DatabaseSync(path.join(profilePath, 'History'));
  history.exec('CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, last_visit_time INTEGER)');
  const insertHistory = history.prepare('INSERT INTO urls (url, title, last_visit_time) VALUES (?, ?, ?)');
  insertHistory.run('https://example.com/', 'Example', msToWebkitMicros(1700000000000));
  insertHistory.run('https://ya.ru/', 'Яндекс', msToWebkitMicros(1700000100000));
  insertHistory.run('chrome://settings', 'Settings', msToWebkitMicros(1700000200000));
  history.close();

  const key = crypto.randomBytes(32);
  const sentinel = Buffer.from('fake-dpapi-sentinel-bytes');
  fs.writeFileSync(
    path.join(userDataDir, 'Local State'),
    JSON.stringify({
      os_crypt: { encrypted_key: Buffer.concat([Buffer.from('DPAPI'), sentinel]).toString('base64') },
    }),
    'utf8',
  );

  const loginDb = new DatabaseSync(path.join(profilePath, 'Login Data'));
  loginDb.exec('CREATE TABLE logins (origin_url TEXT, username_value TEXT, password_value BLOB)');
  const passwordBlob = options.v20
    ? Buffer.concat([Buffer.from('v20', 'ascii'), crypto.randomBytes(40)])
    : encryptV10(options.password ?? 'ImportedSecret!1', key);
  loginDb
    .prepare('INSERT INTO logins (origin_url, username_value, password_value) VALUES (?, ?, ?)')
    .run('https://example.com/login', 'user@example.com', passwordBlob);
  loginDb
    .prepare('INSERT INTO logins (origin_url, username_value, password_value) VALUES (?, ?, ?)')
    .run('https://empty.example', 'nopass', null);
  loginDb.close();

  return { userDataDir, profilePath, key, sentinel };
}

describe('Import from Chromium browsers', () => {
  it('parses bookmarks recursively and skips non-http links', () => {
    const parsed = parseChromiumBookmarks(
      JSON.stringify({
        roots: {
          bookmark_bar: {
            children: [
              { type: 'url', name: 'A', url: 'https://a.example/' },
              { type: 'folder', children: [{ type: 'url', name: 'B', url: 'http://b.example/' }] },
            ],
          },
          other: { children: [{ type: 'url', name: 'JS', url: 'javascript:alert(1)' }] },
        },
      }),
    );
    assert.deepEqual(
      parsed.map((b) => b.url),
      ['https://a.example/', 'http://b.example/'],
    );
    assert.equal(parsed[0].title, 'A');
  });

  it('decrypts v10 AES-256-GCM payload and rejects a wrong key', () => {
    const key = crypto.randomBytes(32);
    const blob = encryptV10('S3cret!Value', key);
    assert.equal(decryptAesGcmPayload(blob, key), 'S3cret!Value');
    assert.equal(decryptAesGcmPayload(blob, crypto.randomBytes(32)), null);
    assert.equal(decryptAesGcmPayload(Buffer.from('short'), key), null);
  });

  it('converts WebKit microseconds to Unix milliseconds', () => {
    const ms = 1700000000000;
    assert.equal(webkitMicrosToMs(msToWebkitMicros(ms)), ms);
    assert.equal(webkitMicrosToMs(0) > 0, true);
  });

  it('parses CSV passwords with BOM, quotes and duplicate rows', () => {
    const csv =
      '\uFEFFname,url,username,password,note\r\n' +
      'Example,"https://example.com/login",alice,"pa,ss""word""",note\r\n' +
      'Bad,javascript:alert(1),bob,secret,\r\n' +
      'NoPass,https://nopass.example,carol,,x\r\n';
    const entries = parseCsvPasswords(csv);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].origin, 'https://example.com/login');
    assert.equal(entries[0].username, 'alice');
    assert.equal(entries[0].password, 'pa,ss"word"');
    assert.equal(entries[0].title, 'Example');
  });

  it('scans a Chromium profile, imports bookmarks/history and decrypts v10 passwords into the vault', async () => {
    const dir = makeTempDir('oasis-import-profile-');
    try {
      const fakeRoot = path.join(dir, 'FakeBrowser');
      const { userDataDir, key, sentinel } = createFakeChromiumProfile(fakeRoot, {
        password: 'VaultImported!42',
      });
      const vault = new VaultService({ vaultFilePath: path.join(dir, 'vault.oasis.enc') });
      vault.setup('MasterPass#2026');
      const settingsStore = new SettingsStore(path.join(dir, 'settings'));
      const dpapi = async (blob: Buffer): Promise<Buffer> => {
        if (!blob.equals(sentinel)) {
          throw new Error('unexpected dpapi blob');
        }
        return key;
      };
      const service = new BrowserImportService({
        settingsStore,
        getVault: () => vault,
        dpapi,
        locations: () => [{ id: 'test', name: 'Test Browser', userDataDir }],
      });

      const profiles = listChromiumProfiles([{ id: 'test', name: 'Test Browser', userDataDir }]);
      assert.equal(profiles.length, 1);
      assert.equal(profiles[0].profileId, 'test:Default');

      const scanned = await service.scan();
      assert.equal(scanned.length, 1);
      assert.equal(scanned[0].bookmarksCount, 3);
      assert.equal(scanned[0].historyCount, 3);
      assert.equal(scanned[0].passwordCount, 1);
      assert.equal(scanned[0].passwordFormat, 'v10');
      assert.equal(scanned[0].passwordsImportable, true);

      const dataRes = await service.importProfile(scanned[0].id, { bookmarks: true, history: true });
      assert.equal(dataRes.bookmarksAdded, 3);
      assert.equal(dataRes.historyAdded, 2);
      const reloaded = new SettingsStore(path.join(dir, 'settings'));
      assert.equal(reloaded.getBookmarks().length, 3);
      assert.equal(reloaded.getHistory().length, 2);

      // Re-import is idempotent.
      const dataAgain = await service.importProfile(scanned[0].id, { bookmarks: true, history: true });
      assert.equal(dataAgain.bookmarksAdded, 0);
      assert.equal(dataAgain.historyAdded, 0);

      const pwRes = await service.importProfile(scanned[0].id, { passwords: true });
      assert.equal(pwRes.passwordsImported, 1);
      assert.equal(pwRes.passwordsAppBound, 0);
      assert.equal(vault.listEntries().length, 1);
      const full = vault.getEntry(vault.listEntries()[0].id);
      assert.equal(full?.password, 'VaultImported!42');
      assert.equal(full?.username, 'user@example.com');
      assert.equal(full?.origin, 'https://example.com');

      // Plaintext must not leak to disk.
      const vaultRaw = fs.readFileSync(path.join(dir, 'vault.oasis.enc'), 'utf8');
      assert.equal(vaultRaw.includes('VaultImported!42'), false);

      // Duplicate import skipped.
      const pwAgain = await service.importProfile(scanned[0].id, { passwords: true });
      assert.equal(pwAgain.passwordsImported, 0);
      assert.equal(pwAgain.passwordsSkippedDuplicate, 1);

      // Locked vault blocks password import.
      vault.lock();
      await assert.rejects(
        () => service.importProfile(scanned[0].id, { passwords: true }),
        /заблокирован/i,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('marks v20 app-bound passwords as non-importable and skips them safely', async () => {
    const dir = makeTempDir('oasis-import-v20-');
    try {
      const fakeRoot = path.join(dir, 'FakeBrowser');
      const { userDataDir, key, sentinel } = createFakeChromiumProfile(fakeRoot, { v20: true });
      const vault = new VaultService({ vaultFilePath: path.join(dir, 'vault.oasis.enc') });
      vault.setup('MasterPass#2026');
      const settingsStore = new SettingsStore(path.join(dir, 'settings'));
      const service = new BrowserImportService({
        settingsStore,
        getVault: () => vault,
        dpapi: async (blob: Buffer) => {
          if (!blob.equals(sentinel)) {
            throw new Error('unexpected dpapi blob');
          }
          return key;
        },
        locations: () => [{ id: 'test', name: 'Test Browser', userDataDir }],
      });

      const scanned = await service.scan();
      assert.equal(scanned[0].appBoundCount, 1);
      assert.equal(scanned[0].passwordFormat, 'v20');
      assert.equal(scanned[0].passwordsImportable, false);

      const res = await service.importProfile(scanned[0].id, { passwords: true });
      assert.equal(res.passwordsImported, 0);
      assert.equal(res.passwordsAppBound, 1);
      assert.equal(vault.listEntries().length, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('imports CSV passwords into the unlocked vault and deduplicates', async () => {
    const dir = makeTempDir('oasis-import-csv-');
    try {
      const vault = new VaultService({ vaultFilePath: path.join(dir, 'vault.oasis.enc') });
      vault.setup('MasterPass#2026');
      const settingsStore = new SettingsStore(path.join(dir, 'settings'));
      const service = new BrowserImportService({
        settingsStore,
        getVault: () => vault,
        dpapi: async () => {
          throw new Error('not needed');
        },
        locations: () => [],
      });

      const csvPath = path.join(dir, 'passwords.csv');
      fs.writeFileSync(
        csvPath,
        'name,url,username,password,note\n' +
          'Example,https://example.com,alice,SecretCsv!1,\n' +
          'Example dup,https://example.com/home,alice,SecretCsv!2,\n' +
          'Habr,https://habr.com, bob ,SecretCsv!3,\n',
        'utf8',
      );

      const res = await service.importCsvFile(csvPath);
      assert.equal(res.passwordsImported, 2);
      assert.equal(res.passwordsSkippedDuplicate, 1);
      assert.equal(vault.listEntries().length, 2);

      vault.lock();
      await assert.rejects(() => service.importCsvFile(csvPath), /заблокирован/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Launch URL extraction & default-browser registry entries', () => {
  it('extracts http(s) and oasis URLs from argv while skipping flags', () => {
    assert.equal(
      extractLaunchUrl(['C:\\Oasis\\Oasis.exe', '--no-sandbox', '--user-data-dir=C:\\x', 'https://example.com/a?b=1']),
      'https://example.com/a?b=1',
    );
    assert.equal(extractLaunchUrl(['C:\\Oasis\\Oasis.exe', '"http://ya.ru/"']), 'http://ya.ru/');
    assert.equal(extractLaunchUrl(['C:\\Oasis\\Oasis.exe', 'oasis://tablo']), 'oasis://tablo');
    assert.equal(extractLaunchUrl(['electron.exe', '.']), null);
    assert.equal(extractLaunchUrl(['Oasis.exe', '--type=renderer']), null);
  });

  it('builds HKCU registry entries for Oasis as a browser', () => {
    const entries = buildDefaultBrowserRegistryEntries('C:\\Users\\User\\AppData\\Local\\Programs\\Oasis\\Oasis.exe');
    const byKey = (key: string, valueName: string | null) =>
      entries.find((e) => e.key === key && e.valueName === valueName)?.value;

    assert.equal(buildLaunchCommand('C:\\Oasis\\Oasis.exe'), '"C:\\Oasis\\Oasis.exe" "%1"');
    assert.equal(
      byKey('HKCU\\Software\\Classes\\OasisBrowserHTML\\shell\\open\\command', null),
      '"C:\\Users\\User\\AppData\\Local\\Programs\\Oasis\\Oasis.exe" "%1"',
    );
    assert.equal(
      byKey('HKCU\\Software\\Clients\\StartMenuInternet\\OasisBrowser\\Capabilities\\URLAssociations\\http', 'ProgId'),
      'OasisBrowserHTML',
    );
    assert.equal(
      byKey('HKCU\\Software\\Clients\\StartMenuInternet\\OasisBrowser\\Capabilities\\URLAssociations\\https', 'ProgId'),
      'OasisBrowserHTML',
    );
    assert.equal(
      byKey('HKCU\\Software\\RegisteredApplications', 'OasisBrowser'),
      'Software\\Clients\\StartMenuInternet\\OasisBrowser\\Capabilities',
    );
    assert.equal(
      entries.every((e) => e.key.startsWith('HKCU\\')),
      true,
      'registration must stay in HKCU without admin rights',
    );
  });
});
