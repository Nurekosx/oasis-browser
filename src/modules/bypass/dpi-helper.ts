import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ZAPRET_PROCESS_NAMES = new Set(['winws.exe', 'winws2.exe']);

export interface ZapretStatus {
  running: boolean;
  processNames: string[];
}

export interface DpiHelperConfig {
  binaryPath: string;
  args: string[];
}

export interface DpiHelperStatus {
  running: boolean;
  pid?: number;
  binaryPath: string;
  lastError?: string;
}

export async function detectRunningZapret(): Promise<ZapretStatus> {
  if (process.platform !== 'win32') {
    return { running: false, processNames: [] };
  }

  try {
    const { stdout } = await execFileAsync(
      'tasklist.exe',
      ['/FO', 'CSV', '/NH'],
      { timeout: 2000, windowsHide: true, encoding: 'utf8' },
    );

    const found = new Set<string>();
    for (const line of stdout.split(/\r?\n/)) {
      const match = line.match(/^"([^"]+)"/);
      if (!match) {
        continue;
      }
      const imageName = match[1].trim();
      if (ZAPRET_PROCESS_NAMES.has(imageName.toLowerCase())) {
        found.add(imageName);
      }
    }

    const processNames = Array.from(found);
    return { running: processNames.length > 0, processNames };
  } catch {
    return { running: false, processNames: [] };
  }
}

export class ManagedDpiHelper {
  private child: ChildProcess | null = null;
  private binaryPath = '';
  private lastError: string | undefined;

  start(config: DpiHelperConfig): boolean {
    const nextPath = config.binaryPath.trim();
    this.binaryPath = nextPath;

    if (!nextPath) {
      this.lastError = undefined;
      return false;
    }

    if (this.child && this.child.exitCode === null && !this.child.killed) {
      return true;
    }

    if (!fs.existsSync(nextPath)) {
      this.lastError = `Файл DPI-хелпера не найден: ${nextPath}`;
      return false;
    }

    try {
      const safeArgs = Array.isArray(config.args)
        ? config.args.filter((arg): arg is string => typeof arg === 'string')
        : [];

      const proc = spawn(nextPath, safeArgs, {
        stdio: 'ignore',
        windowsHide: true,
        shell: false,
      });

      this.child = proc;
      this.lastError = undefined;

      proc.on('error', (err) => {
        if (this.child === proc) {
          this.lastError = err.message;
          this.child = null;
        }
      });

      proc.on('exit', () => {
        if (this.child === proc) {
          this.child = null;
        }
      });

      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.child = null;
      return false;
    }
  }

  async stop(): Promise<void> {
    const proc = this.child;
    this.child = null;

    if (!proc) {
      return;
    }

    if (proc.exitCode !== null || proc.killed) {
      return;
    }

    const pid = proc.pid;

    await new Promise<void>((resolve) => {
      let finished = false;
      const done = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        clearTimeout(forceTimer);
        resolve();
      };

      proc.once('exit', done);

      const forceTimer = setTimeout(() => {
        if (pid && process.platform === 'win32') {
          void execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
            timeout: 2000,
            windowsHide: true,
          }).catch(() => {
            // Process may already have exited.
          }).finally(done);
        } else {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore already-dead process.
          }
          done();
        }
      }, 1000);

      try {
        proc.kill();
      } catch {
        done();
      }
    });
  }

  getStatus(): DpiHelperStatus {
    const running = Boolean(this.child && this.child.exitCode === null && !this.child.killed);
    return {
      running,
      pid: running ? this.child?.pid : undefined,
      binaryPath: this.binaryPath,
      lastError: this.lastError,
    };
  }
}
