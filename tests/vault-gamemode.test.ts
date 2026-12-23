import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { SecretStore } from '../src/main/secret-store.ts';
import type { SecretCipher } from '../src/main/secret-store.ts';
import { LocalGameServer } from '../src/modules/game-mode/local-game-server.ts';
import { applyChromiumGameFlags } from '../src/modules/game-mode/index.ts';
import { VaultService } from '../src/modules/password-vault/index.ts';
import {
  AUTH_TAG_LENGTH_BYTES,
  IV_LENGTH_BYTES,
  SALT_LENGTH_BYTES,
  decryptVaultFile,
  encryptVaultFile,
  generateStrongPassword,
  isExactOriginMatch,
  readVaultContainer,
  writeVaultContainerAtomic,
} from '../src/modules/password-vault/vault-crypto.ts';
import type { VaultEntry } from '../src/modules/password-vault/vault-crypto.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeCipher(secretTag: string): SecretCipher {
  const key = crypto.createHash('sha256').update(secretTag).digest();
  return {
    isEncryptionAvailable: () => true,
    encryptString(plainText: string): Buffer {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, ct]);
    },
    decryptString(encrypted: Buffer): string {
      const iv = encrypted.subarray(0, 12);
      const tag = encrypted.subarray(12, 28);
      const ct = encrypted.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    },
  };
}

function rawHttpGet(
  host: string,
  port: number,
  rawPath: string,
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host,
        port,
        method: 'GET',
        path: rawPath,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('Password Vault Crypto & Service', () => {
  it('performs vault.oasis.enc scrypt + AES-256-GCM roundtrip with atomic write', () => {
    const dir = makeTempDir('oasis-vault-roundtrip-');
    try {
      const vaultPath = path.join(dir, 'vault.oasis.enc');
      const now = Date.now();
      const entries: VaultEntry[] = [
        {
          id: 'entry-1',
          title: 'Банк',
          origin: 'https://bank.ru',
          username: 'user@bank.ru',
          password: 'S3cure!Password#2026',
          notes: 'Тестовая запись',
          createdAt: now,
          updatedAt: now,
        },
      ];

      const container = encryptVaultFile(vaultPath, entries, 'Master#Oasis!2026');
      assert.equal(container.version, 1);
      assert.equal(container.deviceBound, false);
      assert.equal(Buffer.from(container.salt, 'base64').length, SALT_LENGTH_BYTES);
      assert.equal(Buffer.from(container.iv, 'base64').length, IV_LENGTH_BYTES);
      assert.equal(Buffer.from(container.authTag, 'base64').length, AUTH_TAG_LENGTH_BYTES);

      // No leftover temporary files after atomic rename.
      const files = fs.readdirSync(dir);
      assert.deepEqual(files, ['vault.oasis.enc']);

      // Plaintext secret must not appear on disk.
      const rawDisk = fs.readFileSync(vaultPath, 'utf8');
      assert.equal(rawDisk.includes('S3cure!Password#2026'), false);
      assert.equal(rawDisk.includes('user@bank.ru'), false);

      const decrypted = decryptVaultFile(vaultPath, 'Master#Oasis!2026');
      assert.deepEqual(decrypted, entries);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects wrong master password and tampered authTag', () => {
    const dir = makeTempDir('oasis-vault-tamper-');
    try {
      const vaultPath = path.join(dir, 'vault.oasis.enc');
      encryptVaultFile(
        vaultPath,
        [
          {
            id: 'e1',
            title: 'Почта',
            origin: 'https://mail.ru',
            username: 'alice',
            password: 'CorrectHorseBatteryStaple!',
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        'ValidMasterPass!1',
      );

      assert.throws(() => {
        decryptVaultFile(vaultPath, 'WrongMasterPass!2');
      });

      const original = readVaultContainer(vaultPath);
      const tagBytes = Buffer.from(original.authTag, 'base64');
      tagBytes[0] ^= 0xff;
      const tampered = { ...original, authTag: tagBytes.toString('base64') };
      writeVaultContainerAtomic(vaultPath, tampered);

      assert.throws(() => {
        decryptVaultFile(vaultPath, 'ValidMasterPass!1');
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports device-bound HKDF mixing with SecretStore', () => {
    const dir = makeTempDir('oasis-vault-device-');
    try {
      const secretsA = new SecretStore(dir, createFakeCipher('machine-A'));
      const vaultPath = path.join(dir, 'vault.oasis.enc');

      const service = new VaultService({ vaultFilePath: vaultPath, secrets: secretsA });
      service.setup('StrongDeviceMaster!9', { deviceBound: true });
      service.saveEntry({
        title: 'Госуслуги',
        origin: 'https://www.gosuslugi.ru',
        username: '+79001234567',
        password: 'GovSecretPassword!7',
      });
      service.lock();

      const status = service.getStatus();
      assert.equal(status.exists, true);
      assert.equal(status.deviceBound, true);
      assert.equal(status.unlocked, false);

      // Re-open with same SecretStore succeeds.
      service.unlock('StrongDeviceMaster!9');
      assert.equal(service.listEntries().length, 1);
      service.lock();

      // Re-open without SecretStore fails.
      const unboundService = new VaultService({ vaultFilePath: vaultPath });
      assert.throws(() => {
        unboundService.unlock('StrongDeviceMaster!9');
      });

      // Re-open with wrong machine SecretStore fails.
      const otherMachineDir = makeTempDir('oasis-vault-other-');
      try {
        const secretsB = new SecretStore(otherMachineDir, createFakeCipher('machine-B'));
        secretsB.setSecret('vault.deviceKey', crypto.randomBytes(32).toString('base64'));
        const otherService = new VaultService({ vaultFilePath: vaultPath, secrets: secretsB });
        assert.throws(() => {
          otherService.unlock('StrongDeviceMaster!9');
        });
      } finally {
        fs.rmSync(otherMachineDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lock() zeroes the in-memory keyBuffer and clears unlocked entries', () => {
    const dir = makeTempDir('oasis-vault-lock-');
    try {
      const vaultPath = path.join(dir, 'vault.oasis.enc');
      const service = new VaultService({ vaultFilePath: vaultPath });
      service.setup('ZeroizeMaster!12345');
      service.saveEntry({
        title: 'Test',
        origin: 'https://example.org',
        username: 'tester',
        password: 'SecretValue99!',
      });

      const keyRef = (service as unknown as { keyBuffer: Buffer | null }).keyBuffer;
      assert.ok(keyRef && Buffer.isBuffer(keyRef));
      assert.equal(keyRef.length, 32);
      assert.equal(keyRef.every((b) => b === 0), false);

      service.lock();

      assert.equal(service.isUnlocked(), false);
      assert.equal((service as unknown as { keyBuffer: Buffer | null }).keyBuffer, null);
      assert.equal(
        keyRef.every((b) => b === 0),
        true,
        'Expected keyBuffer bytes to be overwritten with zeros on lock()',
      );
      assert.throws(() => {
        service.listEntries();
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('changeMasterPassword verifies current password, preserves entries and re-encrypts atomically', () => {
    const dir = makeTempDir('oasis-vault-change-');
    try {
      const secrets = new SecretStore(dir, createFakeCipher('machine-change'));
      const vaultPath = path.join(dir, 'vault.oasis.enc');
      const service = new VaultService({ vaultFilePath: vaultPath, secrets });
      service.setup('OldMaster#2026', { deviceBound: true });
      service.saveEntry({
        title: 'Банк',
        origin: 'https://bank.ru',
        username: 'client@bank.ru',
        password: 'EntrySecret!1',
      });
      const before = readVaultContainer(vaultPath);
      service.lock();

      // Wrong current password is rejected and the file on disk stays byte-identical.
      const beforeRaw = fs.readFileSync(vaultPath, 'utf8');
      assert.throws(() => service.changeMasterPassword('WrongMaster#2026', 'NewMaster#2026'));
      assert.equal(fs.readFileSync(vaultPath, 'utf8'), beforeRaw);

      // Weak / identical new passwords are rejected.
      assert.throws(() => service.changeMasterPassword('OldMaster#2026', 'short'));
      assert.throws(() => service.changeMasterPassword('OldMaster#2026', 'OldMaster#2026'));

      // Change works from the locked state and keeps the vault locked.
      const lockedStatus = service.changeMasterPassword('OldMaster#2026', 'NewMaster#2026');
      assert.equal(lockedStatus.unlocked, false);
      assert.equal(lockedStatus.exists, true);

      const after = readVaultContainer(vaultPath);
      assert.notEqual(after.salt, before.salt);
      assert.notEqual(after.ciphertext, before.ciphertext);
      assert.equal(after.deviceBound, true);
      assert.equal(after.version, 1);
      assert.equal(
        fs.readdirSync(dir).filter((name) => name.includes('.tmp')).length,
        0,
        'no temporary files should remain after atomic write',
      );

      // Old password no longer unlocks; new password restores the entry.
      assert.throws(() => service.unlock('OldMaster#2026'));
      service.unlock('NewMaster#2026');
      const entries = service.listEntries();
      assert.equal(entries.length, 1);
      assert.equal(entries[0].title, 'Банк');
      const full = service.getEntry(entries[0].id);
      assert.equal(full?.password, 'EntrySecret!1');

      // Change while unlocked keeps the session unlocked and allows further saves.
      service.changeMasterPassword('NewMaster#2026', 'ThirdMaster#2026');
      assert.equal(service.isUnlocked(), true);
      service.saveEntry({
        title: 'Почта',
        origin: 'https://mail.ru',
        username: 'user@mail.ru',
        password: 'AnotherSecret!2',
      });
      assert.equal(service.listEntries().length, 2);
      service.lock();
      service.unlock('ThirdMaster#2026');
      assert.equal(service.listEntries().length, 2);

      const raw = fs.readFileSync(vaultPath, 'utf8');
      assert.equal(raw.includes('EntrySecret!1'), false);
      assert.equal(raw.includes('AnotherSecret!2'), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces exact origin matching (protocol + hostname + port)', () => {
    assert.equal(isExactOriginMatch('https://bank.ru/login', 'https://bank.ru'), true);
    assert.equal(isExactOriginMatch('https://bank.ru:443/account?tab=1', 'https://bank.ru'), true);
    assert.equal(isExactOriginMatch('https://bank.ru/login', 'https://evil-bank.ru'), false);
    assert.equal(isExactOriginMatch('http://bank.ru/login', 'https://bank.ru'), false);
    assert.equal(isExactOriginMatch('https://bank.ru/login', 'http://bank.ru'), false);
    assert.equal(isExactOriginMatch('https://bank.ru:8443/login', 'https://bank.ru'), false);
    assert.equal(isExactOriginMatch('https://sub.bank.ru/login', 'https://bank.ru'), false);
    assert.equal(isExactOriginMatch('javascript:alert(1)', 'https://bank.ru'), false);
    assert.equal(isExactOriginMatch('not-a-url', 'https://bank.ru'), false);
  });

  it('generates strong passwords via crypto.randomInt honoring character classes', () => {
    const pw1 = generateStrongPassword({
      length: 28,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
    });
    const pw2 = generateStrongPassword({ length: 28 });

    assert.equal(pw1.length, 28);
    assert.notEqual(pw1, pw2);
    assert.match(pw1, /[A-Z]/);
    assert.match(pw1, /[a-z]/);
    assert.match(pw1, /[0-9]/);
    assert.match(pw1, /[!@#$%^&*()\-_=+\[\]{}:;,.?]/);
  });
});

describe('Game Mode & LocalGameServer', () => {
  it('appends required Chromium WebGPU/WebGL/GPU acceleration switches', () => {
    const switches: Array<[string, string | undefined]> = [];
    applyChromiumGameFlags({
      commandLine: {
        appendSwitch(name: string, value?: string): void {
          switches.push([name, value]);
        },
      },
    });

    const names = new Set(switches.map(([name]) => name));
    assert.equal(names.has('enable-unsafe-webgpu'), true);
    assert.equal(names.has('enable-webgl'), true);
    assert.equal(names.has('enable-gpu-rasterization'), true);
    assert.equal(names.has('enable-zero-copy'), true);
    assert.equal(names.has('enable-oop-rasterization'), true);
    assert.equal(names.has('force_high_performance_gpu'), true);
  });

  it('serves WASM/BR/GZ with COOP/COEP headers and blocks path traversal with 403', async () => {
    const dir = makeTempDir('oasis-game-server-');
    const server = new LocalGameServer();

    try {
      const wasmBytes = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
      const brBytes = Buffer.from('fake-brotli-wasm');
      const gzBytes = Buffer.from('fake-gzip-js');
      const pckBytes = Buffer.from('godot-pck-data');

      fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Game</title>', 'utf8');
      fs.writeFileSync(path.join(dir, 'game.wasm'), wasmBytes);
      fs.writeFileSync(path.join(dir, 'game.wasm.br'), brBytes);
      fs.writeFileSync(path.join(dir, 'game.js.gz'), gzBytes);
      fs.writeFileSync(path.join(dir, 'data.pck'), pckBytes);

      const info = await server.start(dir);
      assert.equal(info.host, '127.0.0.1');
      assert.equal(info.url.startsWith('http://127.0.0.1:'), true);

      const wasmRes = await rawHttpGet('127.0.0.1', info.port, '/game.wasm');
      assert.equal(wasmRes.statusCode, 200);
      assert.equal(wasmRes.headers['content-type'], 'application/wasm');
      assert.equal(wasmRes.headers['cross-origin-opener-policy'], 'same-origin');
      assert.equal(wasmRes.headers['cross-origin-embedder-policy'], 'require-corp');
      assert.equal(wasmRes.headers['cross-origin-resource-policy'], 'same-origin');
      assert.deepEqual(wasmRes.body, wasmBytes);

      const brRes = await rawHttpGet('127.0.0.1', info.port, '/game.wasm.br');
      assert.equal(brRes.statusCode, 200);
      assert.equal(brRes.headers['content-type'], 'application/wasm');
      assert.equal(brRes.headers['content-encoding'], 'br');
      assert.equal(brRes.headers['cross-origin-opener-policy'], 'same-origin');
      assert.equal(brRes.headers['cross-origin-embedder-policy'], 'require-corp');

      const gzRes = await rawHttpGet('127.0.0.1', info.port, '/game.js.gz');
      assert.equal(gzRes.statusCode, 200);
      assert.equal(gzRes.headers['content-type'], 'text/javascript; charset=utf-8');
      assert.equal(gzRes.headers['content-encoding'], 'gzip');

      const pckRes = await rawHttpGet('127.0.0.1', info.port, '/data.pck');
      assert.equal(pckRes.statusCode, 200);
      assert.equal(pckRes.headers['content-type'], 'application/octet-stream');

      // Path traversal probes must return 403 and still carry COOP/COEP headers.
      const probes = [
        '/../../Windows/win.ini',
        '/%2e%2e/%2e%2e/Windows/win.ini',
        '/%252e%252e/%252e%252e/Windows/win.ini',
        '/..\\..\\Windows\\win.ini',
      ];
      for (const probe of probes) {
        const res = await rawHttpGet('127.0.0.1', info.port, probe);
        assert.equal(res.statusCode, 403, `Expected 403 for traversal probe: ${probe}`);
        assert.equal(res.headers['cross-origin-opener-policy'], 'same-origin');
        assert.equal(res.headers['cross-origin-embedder-policy'], 'require-corp');
      }

      await server.stop();
      assert.equal(server.getInfo(), null);

      await assert.rejects(async () => {
        await rawHttpGet('127.0.0.1', info.port, '/index.html');
      });
    } finally {
      await server.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
