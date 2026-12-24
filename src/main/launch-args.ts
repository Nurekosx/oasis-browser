/**
 * Извлекает http(s)-URL или oasis://tablo из argv запуска/второго экземпляра.
 * Флаги Electron (--no-sandbox, --user-data-dir=...) и путь к exe пропускаются.
 */
export function extractLaunchUrl(argv: string[]): string | null {
  if (!Array.isArray(argv)) {
    return null;
  }
  for (let i = 1; i < argv.length; i += 1) {
    const raw = argv[i];
    if (typeof raw !== 'string') {
      continue;
    }
    const arg = raw.trim().replace(/^"|"$/g, '');
    if (!arg || arg.startsWith('-')) {
      continue;
    }
    if (/^https?:\/\//i.test(arg)) {
      return arg;
    }
    if (/^oasis:\/\/tablo\/?$/i.test(arg)) {
      return 'oasis://tablo';
    }
  }
  return null;
}
