import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import path from 'node:path';

export interface GameServerInfo {
  url: string;
  host: '127.0.0.1';
  port: number;
  rootDir: string;
  running: boolean;
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.pck': 'application/octet-stream',
  '.mem': 'application/octet-stream',
  '.symbols': 'application/octet-stream',
  '.unityweb': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const ISOLATION_HEADERS: Record<string, string> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

function isInsideRoot(rootDir: string, candidatePath: string): boolean {
  const relative = path.relative(rootDir, candidatePath);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

function decodeRequestPathname(rawUrl: string): { ok: true; pathname: string } | { ok: false; status: number } {
  const queryIndex = rawUrl.indexOf('?');
  const hashIndex = rawUrl.indexOf('#');
  let cutIndex = rawUrl.length;
  if (queryIndex !== -1 && queryIndex < cutIndex) cutIndex = queryIndex;
  if (hashIndex !== -1 && hashIndex < cutIndex) cutIndex = hashIndex;

  let pathname = rawUrl.slice(0, cutIndex) || '/';
  if (pathname.includes('\0')) {
    return { ok: false, status: 403 };
  }

  for (let pass = 0; pass < 2; pass += 1) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return { ok: false, status: 400 };
    }
    if (decoded === pathname) {
      break;
    }
    pathname = decoded;
  }

  if (pathname.includes('\0')) {
    return { ok: false, status: 403 };
  }

  return { ok: true, pathname };
}

function resolveMimeAndEncoding(filePath: string): {
  contentType: string;
  contentEncoding: 'br' | 'gzip' | null;
} {
  const lower = filePath.toLowerCase();
  let contentEncoding: 'br' | 'gzip' | null = null;
  let effectivePath = lower;

  if (lower.endsWith('.br')) {
    contentEncoding = 'br';
    effectivePath = lower.slice(0, -3);
  } else if (lower.endsWith('.gz')) {
    contentEncoding = 'gzip';
    effectivePath = lower.slice(0, -3);
  }

  const ext = path.extname(effectivePath);
  const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
  return { contentType, contentEncoding };
}

function sendPlainError(
  res: http.ServerResponse,
  statusCode: number,
  message: string,
): void {
  const body = Buffer.from(message, 'utf8');
  res.writeHead(statusCode, {
    ...ISOLATION_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.byteLength,
  });
  res.end(body);
}

export class LocalGameServer {
  private server: http.Server | null = null;
  private sockets: Set<Socket> = new Set();
  private info: GameServerInfo | null = null;

  getInfo(): GameServerInfo | null {
    return this.info ? { ...this.info } : null;
  }

  async start(rootDir: string): Promise<GameServerInfo> {
    if (typeof rootDir !== 'string' || rootDir.trim().length === 0) {
      throw new Error('Укажите папку с файлами HTML5-игры');
    }

    const resolvedRoot = path.resolve(rootDir);
    let rootStat: fs.Stats;
    try {
      rootStat = fs.statSync(resolvedRoot);
    } catch {
      throw new Error(`Папка игры не найдена: ${resolvedRoot}`);
    }
    if (!rootStat.isDirectory()) {
      throw new Error(`Указанный путь не является папкой: ${resolvedRoot}`);
    }

    const realRoot = fs.realpathSync(resolvedRoot);

    await this.stop();

    const server = http.createServer((req, res) => {
      this.handleRequest(realRoot, req, res);
    });

    server.on('connection', (socket: Socket) => {
      this.sockets.add(socket);
      socket.on('close', () => {
        this.sockets.delete(socket);
      });
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error): void => {
        reject(err);
      };
      server.once('error', onError);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', onError);
        resolve();
      });
    });

    const address = server.address() as AddressInfo | null;
    if (!address || typeof address.port !== 'number') {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      throw new Error('Не удалось определить порт локального игрового сервера');
    }

    this.server = server;
    this.info = {
      url: `http://127.0.0.1:${address.port}/`,
      host: '127.0.0.1',
      port: address.port,
      rootDir: realRoot,
      running: true,
    };

    return this.getInfo() as GameServerInfo;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.info = null;

    if (!server) {
      return;
    }

    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();

    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }

    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }

  private handleRequest(
    realRoot: string,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): void {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendPlainError(res, 405, 'Method Not Allowed');
      return;
    }

    const rawUrl = req.url ?? '/';
    const decoded = decodeRequestPathname(rawUrl);
    if (!decoded.ok) {
      sendPlainError(
        res,
        decoded.status,
        decoded.status === 403 ? 'Forbidden' : 'Bad Request',
      );
      return;
    }

    const unifiedPath = decoded.pathname.replaceAll('\\', '/');
    const segments = unifiedPath.split('/');
    if (segments.some((seg) => seg === '..')) {
      sendPlainError(res, 403, 'Forbidden: path traversal detected');
      return;
    }

    if (/^[a-zA-Z]:/.test(unifiedPath.replace(/^\/+/, ''))) {
      sendPlainError(res, 403, 'Forbidden: invalid path');
      return;
    }

    const relativeRequest = unifiedPath.replace(/^\/+/, '');
    const candidate = path.resolve(realRoot, relativeRequest);

    if (!isInsideRoot(realRoot, candidate)) {
      sendPlainError(res, 403, 'Forbidden: path traversal detected');
      return;
    }

    let targetPath = candidate;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(targetPath);
      if (stat.isDirectory()) {
        targetPath = path.join(targetPath, 'index.html');
        stat = fs.statSync(targetPath);
      }
    } catch {
      sendPlainError(res, 404, 'Not Found');
      return;
    }

    if (!stat.isFile()) {
      sendPlainError(res, 404, 'Not Found');
      return;
    }

    let realTarget: string;
    try {
      realTarget = fs.realpathSync(targetPath);
    } catch {
      sendPlainError(res, 404, 'Not Found');
      return;
    }

    if (!isInsideRoot(realRoot, realTarget)) {
      sendPlainError(res, 403, 'Forbidden: symlink escapes root directory');
      return;
    }

    const { contentType, contentEncoding } = resolveMimeAndEncoding(realTarget);
    const headers: Record<string, string | number> = {
      ...ISOLATION_HEADERS,
      'Content-Type': contentType,
      'Content-Length': stat.size,
    };
    if (contentEncoding) {
      headers['Content-Encoding'] = contentEncoding;
    }

    res.writeHead(200, headers);

    if (method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(realTarget);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendPlainError(res, 500, 'Internal Server Error');
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  }
}
