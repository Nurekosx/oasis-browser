import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export interface SecretCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface SecretFilePayload {
  version: 1;
  secrets: Record<string, string>;
}

function writeFileAtomic(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function createElectronSafeStorageCipher(): SecretCipher {
  const req = createRequire(import.meta.url);
  const electron = req('electron') as {
    safeStorage?: {
      isEncryptionAvailable(): boolean;
      encryptString(plainText: string): Buffer;
      decryptString(encrypted: Buffer): string;
    };
  };

  if (!electron?.safeStorage) {
    throw new Error('Electron safeStorage is unavailable in this runtime');
  }

  return electron.safeStorage;
}

export class SecretStore {
  private readonly filePath: string;
  private cipher: SecretCipher | null;

  constructor(userDataPath: string, cipher?: SecretCipher) {
    this.filePath = path.join(userDataPath, 'secrets.enc');
    this.cipher = cipher ?? null;
  }

  private getCipher(): SecretCipher {
    if (!this.cipher) {
      this.cipher = createElectronSafeStorageCipher();
    }
    return this.cipher;
  }

  private readMap(): Record<string, string> {
    if (!fs.existsSync(this.filePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SecretFilePayload>;
      if (parsed && parsed.secrets && typeof parsed.secrets === 'object') {
        const clean: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed.secrets)) {
          if (typeof value === 'string') {
            clean[key] = value;
          }
        }
        return clean;
      }
      return {};
    } catch {
      return {};
    }
  }

  private writeMap(secrets: Record<string, string>): void {
    const payload: SecretFilePayload = {
      version: 1,
      secrets,
    };
    writeFileAtomic(this.filePath, JSON.stringify(payload, null, 2));
  }

  setSecret(name: string, value: string): void {
    const key = name.trim();
    if (!key) {
      throw new Error('Secret name must not be empty');
    }
    const cipher = this.getCipher();
    if (!cipher.isEncryptionAvailable()) {
      throw new Error('OS-backed secret encryption (safeStorage) is not available');
    }

    const encrypted = cipher.encryptString(value);
    const map = this.readMap();
    map[key] = encrypted.toString('base64');
    this.writeMap(map);
  }

  getSecret(name: string): string | null {
    const key = name.trim();
    if (!key) {
      return null;
    }
    const map = this.readMap();
    const encoded = map[key];
    if (!encoded) {
      return null;
    }

    const cipher = this.getCipher();
    if (!cipher.isEncryptionAvailable()) {
      throw new Error('OS-backed secret decryption (safeStorage) is not available');
    }

    try {
      return cipher.decryptString(Buffer.from(encoded, 'base64'));
    } catch {
      return null;
    }
  }

  hasSecret(name: string): boolean {
    const key = name.trim();
    if (!key) {
      return false;
    }
    const map = this.readMap();
    return Object.prototype.hasOwnProperty.call(map, key) && map[key].length > 0;
  }

  deleteSecret(name: string): void {
    const key = name.trim();
    if (!key) {
      return;
    }
    const map = this.readMap();
    if (!Object.prototype.hasOwnProperty.call(map, key)) {
      return;
    }
    delete map[key];
    this.writeMap(map);
  }

  listKeys(): string[] {
    return Object.keys(this.readMap()).sort();
  }
}
