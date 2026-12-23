import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { SettingsStore } from '../src/main/storage.ts';
import { findDuplicateTabIds } from '../src/main/tab-utils.ts';
import { ACCENT_COLOR_PRESETS, OASIS_THEMES } from '../src/shared/constants.ts';
import type { OasisThemeId } from '../src/shared/types.ts';

const ALL_THEME_IDS: OasisThemeId[] = [
  'sage',
  'sand',
  'sky',
  'night',
  'forest',
  'gx-crimson',
  'gx-cyber',
  'gx-cyan',
  'gx-emerald',
  'gx-amber',
  'gx-sakura',
];

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-tabs-themes-'));
}

describe('Themes, custom accent color and quick rail settings', () => {
  it('defines metadata for all 11 calm/Yandex and Opera GX themes and valid accent presets', () => {
    const metaIds = OASIS_THEMES.map((t) => t.id).sort();
    assert.deepEqual(metaIds, [...ALL_THEME_IDS].sort());

    const calm = OASIS_THEMES.filter((t) => t.category === 'calm');
    const gx = OASIS_THEMES.filter((t) => t.category === 'gx');
    assert.equal(calm.length, 5);
    assert.equal(gx.length, 6);

    assert.ok(ACCENT_COLOR_PRESETS.length >= 10);
    for (const preset of ACCENT_COLOR_PRESETS) {
      assert.match(preset.hex, /^#[0-9a-fA-F]{6}$/);
    }
  });

  it('persists and validates all 11 theme IDs in SettingsStore', () => {
    const dir = makeTempDir();
    try {
      const store = new SettingsStore(dir);
      for (const themeId of ALL_THEME_IDS) {
        store.updateSettings({ theme: themeId });
        const reloaded = new SettingsStore(dir);
        assert.equal(reloaded.getSettings().theme, themeId);
      }

      // Invalid theme value falls back safely to default 'sage'.
      store.updateSettings({ theme: 'invalid-theme' as OasisThemeId });
      assert.equal(new SettingsStore(dir).getSettings().theme, 'sage');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates customAccentColor hex codes and showQuickRail boolean flag', () => {
    const dir = makeTempDir();
    try {
      const store = new SettingsStore(dir);
      assert.equal(store.getSettings().customAccentColor, '');
      assert.equal(store.getSettings().showQuickRail, true);

      // Valid hex color is normalized and persisted.
      store.updateSettings({ customAccentColor: '#FF1E4E', showQuickRail: false });
      const reloaded = new SettingsStore(dir);
      assert.equal(reloaded.getSettings().customAccentColor, '#ff1e4e');
      assert.equal(reloaded.getSettings().showQuickRail, false);

      // Invalid hex color is rejected back to empty string.
      reloaded.updateSettings({ customAccentColor: 'not-a-color' });
      assert.equal(reloaded.getSettings().customAccentColor, '');

      // Short hex (#fff) is rejected; full #rrggbb required.
      reloaded.updateSettings({ customAccentColor: '#0f0' });
      assert.equal(reloaded.getSettings().customAccentColor, '');

      // setSetting works with CORE_SETTING_KEYS for customAccentColor and showQuickRail.
      reloaded.setSetting('customAccentColor', '#00e5ff');
      reloaded.setSetting('showQuickRail', true);
      const afterSet = new SettingsStore(dir);
      assert.equal(afterSet.getSetting('customAccentColor', ''), '#00e5ff');
      assert.equal(afterSet.getSetting('showQuickRail', false), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('validates and persists font/appearance settings with clamping and safe defaults', () => {
    const dir = makeTempDir();
    try {
      const store = new SettingsStore(dir);
      assert.deepEqual(store.getSettings().appearance, {
        fontFamily: 'system',
        fontSize: 16,
        reduceMotion: false,
      });

      store.updateSettings({
        appearance: { fontFamily: 'georgia', fontSize: 99, reduceMotion: true },
      });
      let reloaded = new SettingsStore(dir).getSettings();
      assert.equal(reloaded.appearance.fontFamily, 'georgia');
      assert.equal(reloaded.appearance.fontSize, 20);
      assert.equal(reloaded.appearance.reduceMotion, true);

      // Invalid values fall back / clamp safely.
      store.updateSettings({
        appearance: {
          fontFamily: 'comic-sans' as never,
          fontSize: 1,
          reduceMotion: false,
        },
      });
      reloaded = new SettingsStore(dir).getSettings();
      assert.equal(reloaded.appearance.fontFamily, 'system');
      assert.equal(reloaded.appearance.fontSize, 14);
      assert.equal(reloaded.appearance.reduceMotion, false);

      // Setting via CORE key path.
      store.setSetting('appearance', { fontFamily: 'mono', fontSize: '18', reduceMotion: true });
      assert.deepEqual(new SettingsStore(dir).getSetting('appearance', null), {
        fontFamily: 'mono',
        fontSize: 18,
        reduceMotion: true,
      });

      // Old settings.json without appearance migrates to defaults without losing other settings.
      const oldDir = makeTempDir();
      try {
        fs.writeFileSync(
          path.join(oldDir, 'settings.json'),
          JSON.stringify({ theme: 'night', showQuickRail: false }),
          'utf8',
        );
        const oldSettings = new SettingsStore(oldDir).getSettings();
        assert.equal(oldSettings.theme, 'night');
        assert.equal(oldSettings.showQuickRail, false);
        assert.deepEqual(oldSettings.appearance, {
          fontFamily: 'system',
          fontSize: 16,
          reduceMotion: false,
        });
      } finally {
        fs.rmSync(oldDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('findDuplicateTabIds', () => {
  it('keeps active and pinned tabs while marking duplicate URLs for closure', () => {
    const duplicates = findDuplicateTabIds([
      { id: 't1', url: 'https://habr.com/ru/articles/', pinned: false, active: false },
      { id: 't2', url: 'https://HABR.COM/ru/articles#comments', pinned: false, active: true },
      { id: 't3', url: 'https://ya.ru', pinned: true, active: false },
      { id: 't4', url: 'https://ya.ru/', pinned: false, active: false },
      { id: 't5', url: 'https://github.com', pinned: false, active: false },
      { id: 't6', url: 'https://github.com/', pinned: false, active: false },
      { id: 't7', url: 'https://github.com', pinned: false, active: false },
      { id: 'tablo-1', url: 'oasis://tablo', pinned: false, active: false },
      { id: 'tablo-2', url: 'oasis://tablo', pinned: false, active: false },
    ]);

    assert.deepEqual(duplicates, ['t1', 't4', 't6', 't7']);
  });

  it('never marks multiple pinned tabs or a pinned+active pair as duplicates', () => {
    const duplicates = findDuplicateTabIds([
      { id: 'p1', url: 'https://vk.com', pinned: true, active: false },
      { id: 'p2', url: 'https://vk.com/', pinned: true, active: false },
      { id: 'a1', url: 'https://vk.com', pinned: false, active: true },
      { id: 'x1', url: 'https://vk.com', pinned: false, active: false },
    ]);

    assert.deepEqual(duplicates, ['x1']);
  });
});
