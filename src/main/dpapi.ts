import { spawn } from 'node:child_process';

const DPAPI_SCRIPT =
  'Add-Type -AssemblyName System.Security; ' +
  '$in=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); ' +
  '$out=[System.Security.Cryptography.ProtectedData]::Unprotect($in,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
  '[Console]::Out.Write([Convert]::ToBase64String($out))';

/**
 * Расшифровывает blob Windows DPAPI (CurrentUser) через PowerShell.
 * Используется только для ключа из Local State другого браузера; пароли не логируются.
 */
export function dpapiUnprotect(blob: Buffer, timeoutMs = 15000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (!Buffer.isBuffer(blob) || blob.length === 0) {
      reject(new Error('Пустой DPAPI-блок'));
      return;
    }

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', DPAPI_SCRIPT],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (err: Error | null, value?: Buffer): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // Игнорируем ошибку закрытия процесса.
      }
      if (err) {
        reject(err);
      } else {
        resolve(value ?? Buffer.alloc(0));
      }
    };

    const timer = setTimeout(() => {
      finish(new Error('Таймаут расшифровки DPAPI'));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      finish(new Error(`Не удалось запустить PowerShell для DPAPI: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) {
        return;
      }
      if (code !== 0) {
        finish(new Error('Windows DPAPI не смог расшифровать ключ (другая учётная запись?)'));
        return;
      }
      const trimmed = stdout.trim();
      if (!trimmed) {
        finish(new Error(`Пустой ответ DPAPI${stderr ? `: ${stderr.slice(0, 120)}` : ''}`));
        return;
      }
      try {
        finish(null, Buffer.from(trimmed, 'base64'));
      } catch {
        finish(new Error('Некорректный ответ DPAPI'));
      }
    });

    child.stdin.end(blob.toString('base64'));
  });
}
