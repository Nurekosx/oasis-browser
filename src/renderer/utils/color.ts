const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const ACCENT_CSS_VAR_NAMES = [
  '--oasis-accent',
  '--oasis-accent-hover',
  '--oasis-accent-soft',
  '--oasis-border-strong',
  '--oasis-bg-glow-1',
  '--oasis-accent-text',
  '--oasis-tab-active-line',
] as const;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHexColor(hex: string): Rgb | null {
  const trimmed = hex.trim();
  if (!HEX_COLOR_RE.test(trimmed)) {
    return null;
  }
  return {
    r: Number.parseInt(trimmed.slice(1, 3), 16),
    g: Number.parseInt(trimmed.slice(3, 5), 16),
    b: Number.parseInt(trimmed.slice(5, 7), 16),
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHex({ r, g, b }: Rgb): string {
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g).toString(16).padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function shiftBrightness(rgb: Rgb, delta: number): Rgb {
  if (delta >= 0) {
    return {
      r: rgb.r + (255 - rgb.r) * delta,
      g: rgb.g + (255 - rgb.g) * delta,
      b: rgb.b + (255 - rgb.b) * delta,
    };
  }
  const factor = 1 + delta;
  return {
    r: rgb.r * factor,
    g: rgb.g * factor,
    b: rgb.b * factor,
  };
}

export function buildAccentCssVars(hex: string): Record<string, string> | null {
  const rgb = parseHexColor(hex);
  if (!rgb) {
    return null;
  }

  const normalized = toHex(rgb);
  const lum = relativeLuminance(rgb);
  const hover = toHex(shiftBrightness(rgb, lum > 0.45 ? -0.14 : 0.16));
  const accentText = lum > 0.42 ? '#0b0e13' : '#f8fafc';

  return {
    '--oasis-accent': normalized,
    '--oasis-accent-hover': hover,
    '--oasis-accent-soft': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`,
    '--oasis-border-strong': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.4)`,
    '--oasis-bg-glow-1': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22)`,
    '--oasis-accent-text': accentText,
    '--oasis-tab-active-line': normalized,
  };
}

export function applyCustomAccentColor(root: HTMLElement, hex: string): void {
  const vars = buildAccentCssVars(hex);
  if (!vars) {
    for (const name of ACCENT_CSS_VAR_NAMES) {
      root.style.removeProperty(name);
    }
    return;
  }
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value);
  }
}
