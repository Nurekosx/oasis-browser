import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const VAULT_FORMAT_VERSION = 1 as const;
export const VAULT_FILENAME = 'vault.oasis.enc';
export const VAULT_DEVICE_KEY_SECRET_NAME = 'vault.deviceKey';

export const SCRYPT_PARAMS = Object.freeze({
  N: 32768,
  r: 8,
  p: 1,
  keyLength: 32,
  maxmem: 64 * 1024 * 1024,
});

export const SALT_LENGTH_BYTES = 32;
export const IV_LENGTH_BYTES = 12;
export const AUTH_TAG_LENGTH_BYTES = 16;
export const DEVICE_KEY_LENGTH_BYTES = 32;
export const HKDF_INFO = 'oasis-vault-device-v1';

export interface VaultEntry {
  id: string;
  title: string;
  origin: string;
  username: string;
  password: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface VaultPayload {
  entries: VaultEntry[];
}

export interface VaultFileContainer {
  version: 1;
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  deviceBound: boolean;
  updatedAt: number;
}

export interface PasswordGeneratorOptions {
  length?: number;
  uppercase?: boolean;
  lowercase?: boolean;
  digits?: boolean;
  symbols?: boolean;
}

const UPPERCASE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZIO';
const LOWERCASE_CHARS = 'abcdefghijkmnopqrstuvwxyzl';
const DIGIT_CHARS = '0123456789';
const SYMBOL_CHARS = '!@#$%^&*()-_=+[]{}:;,.?';

export function zeroBuffer(buffer: Buffer | null | undefined): void {
  if (buffer && Buffer.isBuffer(buffer)) {
    buffer.fill(0);
  }
}

function buildAad(version: number, deviceBound: boolean): Buffer {
  return Buffer.from(`oasis-vault:v${version}:db=${deviceBound ? '1' : '0'}`, 'utf8');
}

function assertBase64Field(value: unknown, fieldName: string): Buffer {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Повреждённый контейнер сейфа: некорректное поле ${fieldName}`);
  }
  return Buffer.from(value, 'base64');
}

export function generateSalt(): Buffer {
  return crypto.randomBytes(SALT_LENGTH_BYTES);
}

export function deriveVaultKey(
  masterPassword: string,
  salt: Buffer,
  deviceKey?: Buffer | null,
): Buffer {
  if (typeof masterPassword !== 'string' || masterPassword.length === 0) {
    throw new Error('Мастер-пароль не может быть пустым');
  }
  if (!Buffer.isBuffer(salt) || salt.length !== SALT_LENGTH_BYTES) {
    throw new Error(`Некорректная длина соли: ожидается ${SALT_LENGTH_BYTES} байт`);
  }

  const scryptKey = crypto.scryptSync(masterPassword, salt, SCRYPT_PARAMS.keyLength, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });

  if (!deviceKey) {
    return scryptKey;
  }

  if (!Buffer.isBuffer(deviceKey) || deviceKey.length !== DEVICE_KEY_LENGTH_BYTES) {
    zeroBuffer(scryptKey);
    throw new Error(`Некорректный ключ устройства: ожидается ${DEVICE_KEY_LENGTH_BYTES} байт`);
  }

  const combinedIkm = Buffer.concat([scryptKey, deviceKey]);
  try {
    const derived = crypto.hkdfSync('sha256', combinedIkm, salt, HKDF_INFO, SCRYPT_PARAMS.keyLength);
    return Buffer.from(derived);
  } finally {
    zeroBuffer(scryptKey);
    zeroBuffer(combinedIkm);
  }
}

export function encryptVaultEntries(
  entries: VaultEntry[],
  key: Buffer,
  salt: Buffer,
  deviceBound: boolean,
): VaultFileContainer {
  if (!Buffer.isBuffer(key) || key.length !== SCRYPT_PARAMS.keyLength) {
    throw new Error('Некорректный ключ шифрования сейфа');
  }
  if (!Buffer.isBuffer(salt) || salt.length !== SALT_LENGTH_BYTES) {
    throw new Error('Некорректная соль сейфа');
  }

  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  cipher.setAAD(buildAad(VAULT_FORMAT_VERSION, deviceBound));

  const payload: VaultPayload = { entries };
  const plainBuffer = Buffer.from(JSON.stringify(payload), 'utf8');

  try {
    const ciphertext = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      version: VAULT_FORMAT_VERSION,
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      deviceBound,
      updatedAt: Date.now(),
    };
  } finally {
    zeroBuffer(plainBuffer);
  }
}

export function decryptVaultContainer(
  container: VaultFileContainer,
  key: Buffer,
): VaultEntry[] {
  if (!Buffer.isBuffer(key) || key.length !== SCRYPT_PARAMS.keyLength) {
    throw new Error('Некорректный ключ расшифровки сейфа');
  }
  if (!container || container.version !== VAULT_FORMAT_VERSION) {
    throw new Error('Неподдерживаемая версия контейнера сейфа');
  }
  if (typeof container.deviceBound !== 'boolean') {
    throw new Error('Повреждённый контейнер сейфа: отсутствует флаг deviceBound');
  }

  const salt = assertBase64Field(container.salt, 'salt');
  const iv = assertBase64Field(container.iv, 'iv');
  const authTag = assertBase64Field(container.authTag, 'authTag');
  const ciphertext =
    typeof container.ciphertext === 'string' ? Buffer.from(container.ciphertext, 'base64') : null;

  if (salt.length !== SALT_LENGTH_BYTES) {
    throw new Error('Повреждённый контейнер сейфа: неверная длина salt');
  }
  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error('Повреждённый контейнер сейфа: неверная длина iv');
  }
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Повреждённый контейнер сейфа: неверная длина authTag');
  }
  if (!ciphertext) {
    throw new Error('Повреждённый контейнер сейфа: отсутствует ciphertext');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAAD(buildAad(container.version, container.deviceBound));
  decipher.setAuthTag(authTag);

  let decrypted: Buffer | null = null;
  try {
    decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('Неверный мастер-пароль или контейнер сейфа повреждён');
  }

  try {
    const parsed = JSON.parse(decrypted.toString('utf8')) as Partial<VaultPayload>;
    if (!parsed || !Array.isArray(parsed.entries)) {
      throw new Error('Повреждённый формат данных внутри сейфа');
    }
    return parsed.entries.filter(
      (item): item is VaultEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.origin === 'string' &&
        typeof item.username === 'string' &&
        typeof item.password === 'string',
    );
  } finally {
    zeroBuffer(decrypted);
  }
}

export function writeVaultContainerAtomic(filePath: string, container: VaultFileContainer): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  const suffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = `${filePath}.${suffix}.tmp`;
  const serialized = JSON.stringify(container, null, 2);

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    fs.writeFileSync(fd, serialized, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error while cleaning up temporary file.
      }
    }
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup failure.
    }
    throw err;
  }
}

export function readVaultContainer(filePath: string): VaultFileContainer {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<VaultFileContainer>;
  if (
    !parsed ||
    parsed.version !== VAULT_FORMAT_VERSION ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.authTag !== 'string' ||
    typeof parsed.ciphertext !== 'string' ||
    typeof parsed.deviceBound !== 'boolean' ||
    typeof parsed.updatedAt !== 'number'
  ) {
    throw new Error('Файл vault.oasis.enc имеет некорректный формат');
  }
  return parsed as VaultFileContainer;
}

export function encryptVaultFile(
  filePath: string,
  entries: VaultEntry[],
  masterPassword: string,
  options?: { deviceBound?: boolean; deviceKey?: Buffer | null },
): VaultFileContainer {
  const deviceBound = Boolean(options?.deviceBound);
  const deviceKey = deviceBound ? (options?.deviceKey ?? null) : null;
  if (deviceBound && !deviceKey) {
    throw new Error('Для привязки к устройству требуется 32-байтный ключ устройства');
  }
  const salt = generateSalt();
  const key = deriveVaultKey(masterPassword, salt, deviceKey);
  try {
    const container = encryptVaultEntries(entries, key, salt, deviceBound);
    writeVaultContainerAtomic(filePath, container);
    return container;
  } finally {
    zeroBuffer(key);
  }
}

export function decryptVaultFile(
  filePath: string,
  masterPassword: string,
  deviceKey?: Buffer | null,
): VaultEntry[] {
  const container = readVaultContainer(filePath);
  const key = deriveVaultKey(
    masterPassword,
    Buffer.from(container.salt, 'base64'),
    container.deviceBound ? (deviceKey ?? null) : null,
  );
  try {
    return decryptVaultContainer(container, key);
  } finally {
    zeroBuffer(key);
  }
}

export function normalizeOrigin(input: string): string | null {
  if (typeof input !== 'string') {
    return null;
  }
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.origin === 'null') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isExactOriginMatch(tabUrl: string, entryOrigin: string): boolean {
  if (typeof tabUrl !== 'string' || typeof entryOrigin !== 'string') {
    return false;
  }
  try {
    const tabParsed = new URL(tabUrl.trim());
    const entryParsed = new URL(entryOrigin.trim());

    if (
      (tabParsed.protocol !== 'http:' && tabParsed.protocol !== 'https:') ||
      (entryParsed.protocol !== 'http:' && entryParsed.protocol !== 'https:')
    ) {
      return false;
    }

    if (tabParsed.origin === 'null' || entryParsed.origin === 'null') {
      return false;
    }

    return (
      tabParsed.protocol === entryParsed.protocol &&
      tabParsed.hostname === entryParsed.hostname &&
      tabParsed.port === entryParsed.port &&
      tabParsed.origin === entryParsed.origin
    );
  } catch {
    return false;
  }
}

export function generateStrongPassword(options: PasswordGeneratorOptions = {}): string {
  const rawLength = typeof options.length === 'number' ? Math.floor(options.length) : 20;
  const length = Math.max(8, Math.min(128, Number.isFinite(rawLength) ? rawLength : 20));

  const useUppercase = options.uppercase ?? true;
  const useLowercase = options.lowercase ?? true;
  const useDigits = options.digits ?? true;
  const useSymbols = options.symbols ?? true;

  const groups: string[] = [];
  if (useUppercase) groups.push(UPPERCASE_CHARS);
  if (useLowercase) groups.push(LOWERCASE_CHARS);
  if (useDigits) groups.push(DIGIT_CHARS);
  if (useSymbols) groups.push(SYMBOL_CHARS);

  if (groups.length === 0) {
    groups.push(UPPERCASE_CHARS, LOWERCASE_CHARS, DIGIT_CHARS);
  }

  const combined = groups.join('');
  const chars: string[] = [];

  for (const group of groups) {
    chars.push(group[crypto.randomInt(0, group.length)]);
  }

  while (chars.length < length) {
    chars.push(combined[crypto.randomInt(0, combined.length)]);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}
