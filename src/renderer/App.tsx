import { useCallback, useEffect, useState } from 'react';
import { TABLO_URL } from '../shared/constants.ts';
import type {
  BookmarkItem,
  DownloadItemState,
  HistoryEntry,
  ResourceStats,
  SidebarPanelId,
  UiWindowState,
} from '../shared/host-contracts.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { ModuleStatus, OasisModuleId } from '../shared/module-contract.ts';
import { DEFAULT_OASIS_SETTINGS } from '../shared/types.ts';
import type {
  OasisSettings,
  OasisThemeId,
  SearchEngineId,
  TabloTile,
  TabState,
  VpnStatusState,
} from '../shared/types.ts';
import { AddressBar } from './components/AddressBar';
import { AllTabsPopover } from './components/AllTabsPopover';
import { FocusExitPill } from './components/FocusExitPill';
import { GameModeHud } from './components/GameModeHud';
import { LibraryModal } from './components/LibraryModal';
import type { LibraryTabId } from './components/LibraryModal';
import { ModuleManagerModal } from './components/ModuleManagerModal';
import { QuickSidebarRail } from './components/QuickSidebarRail';
import { SettingsModal } from './components/SettingsModal';
import { SidebarHost } from './components/SidebarHost';
import { TabBar } from './components/TabBar';
import { ThemeQuickPopover } from './components/ThemeQuickPopover';
import { ZenTablo } from './components/ZenTablo';
import { applyAppearance } from './utils/appearance';
import { applyCustomAccentColor } from './utils/color';
import { natureAudio } from './utils/nature-audio';
import type { NatureSoundId } from './utils/nature-audio';

interface GameModeStatusLike {
  enabled: boolean;
  fullscreen: boolean;
  closeTabShortcutLocked: boolean;
  metrics?: {
    fps: number | null;
    rssMb: number;
    suspendedTabs: number;
  };
}

const INITIAL_UI_STATE: UiWindowState = {
  topChromeHidden: false,
  fullscreen: false,
  sidebarOpen: false,
  quickRailOpen: true,
  activePanel: 'ai',
  uiOverlayOpen: false,
  closeTabShortcutLocked: false,
  focusModeActive: false,
  focusDimLevel: 0,
};

function getNormalizedHost(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase() || null;
  } catch {
    return null;
  }
}

export function App() {
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [settings, setSettings] = useState<OasisSettings>(DEFAULT_OASIS_SETTINGS);
  const [modules, setModules] = useState<ModuleStatus[]>([]);
  const [uiState, setUiState] = useState<UiWindowState>(INITIAL_UI_STATE);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadItemState[]>([]);
  const [vpnStatus, setVpnStatus] = useState<VpnStatusState | null>(null);
  const [gameModeStatus, setGameModeStatus] = useState<GameModeStatusLike | null>(null);
  const [gameModeExitBusy, setGameModeExitBusy] = useState(false);

  const [modulesOpen, setModulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTabId>('bookmarks');
  const [allTabsOpen, setAllTabsOpen] = useState(false);
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const [tabContextMenuOpen, setTabContextMenuOpen] = useState(false);
  const [engineMenuOpen, setEngineMenuOpen] = useState(false);
  const [resourceStats, setResourceStats] = useState<ResourceStats | null>(null);
  const [focusAddressSignal, setFocusAddressSignal] = useState(0);

  const [activeSound, setActiveSound] = useState<NatureSoundId | null>(null);
  const [soundVolume, setSoundVolume] = useState(0.25);

  const anyOverlayOpen =
    modulesOpen ||
    settingsOpen ||
    libraryOpen ||
    allTabsOpen ||
    themePopoverOpen ||
    tabContextMenuOpen ||
    engineMenuOpen;

  // Apply active theme CSS variables and optional custom accent override to document root.
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    applyCustomAccentColor(document.documentElement, settings.customAccentColor);
  }, [settings.customAccentColor]);

  // Apply font family, base UI size and reduced-motion preference.
  useEffect(() => {
    applyAppearance(document.documentElement, settings.appearance);
  }, [settings.appearance]);

  // Keep Main informed whenever any modal or popover/menu opens so native tab WebContentsView hides cleanly.
  useEffect(() => {
    void window.oasis.invoke(OASIS_IPC.ui.overlayState, anyOverlayOpen);
  }, [anyOverlayOpen]);

  const refreshResourceStats = useCallback(async (): Promise<void> => {
    try {
      const next = await window.oasis.invoke<ResourceStats>(OASIS_IPC.ui.getResourceStats);
      setResourceStats(next);
    } catch {
      // Ignore transient errors during shutdown.
    }
  }, []);

  useEffect(() => {
    if (!allTabsOpen) {
      return;
    }
    void refreshResourceStats();
    const timer = window.setInterval(() => {
      void refreshResourceStats();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [allTabsOpen, refreshResourceStats]);

  // Close popovers on Escape.
  useEffect(() => {
    if (!allTabsOpen && !themePopoverOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setAllTabsOpen(false);
        setThemePopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allTabsOpen, themePopoverOpen]);

  // Cleanup nature audio on unmount.
  useEffect(() => {
    return () => {
      natureAudio.stop();
    };
  }, []);

  // Load initial state and subscribe to Main push events.
  useEffect(() => {
    let disposed = false;

    const loadInitial = async (): Promise<void> => {
      const [
        initialTabs,
        initialSettings,
        initialModules,
        initialUi,
        initialBookmarks,
        initialHistory,
        initialDownloads,
      ] = await Promise.all([
        window.oasis.invoke<TabState[]>(OASIS_IPC.tabs.list),
        window.oasis.invoke<OasisSettings>(OASIS_IPC.settings.getAll),
        window.oasis.invoke<ModuleStatus[]>(OASIS_IPC.modules.list),
        window.oasis.invoke<UiWindowState>(OASIS_IPC.ui.getUiState),
        window.oasis.invoke<BookmarkItem[]>(OASIS_IPC.nav.getBookmarks),
        window.oasis.invoke<HistoryEntry[]>(OASIS_IPC.nav.getHistory),
        window.oasis.invoke<DownloadItemState[]>(OASIS_IPC.nav.getDownloads),
      ]);

      if (disposed) return;
      setTabs(initialTabs);
      setSettings(initialSettings);
      setModules(initialModules);
      setUiState(initialUi);
      setBookmarks(initialBookmarks);
      setHistory(initialHistory);
      setDownloads(initialDownloads);

      // Hydrate live network/game statuses once active modules are known.
      if (initialModules.some((m) => m.id === 'bypass' && m.active)) {
        try {
          const initialBypass = await window.oasis.invoke<VpnStatusState>(
            OASIS_IPC.bypass.getStatus,
          );
          if (!disposed && initialBypass) {
            setVpnStatus(initialBypass);
          }
        } catch {
          // Ignore transient module shutdown race.
        }
      }
      if (initialModules.some((m) => m.id === 'game-mode' && m.active)) {
        try {
          const initialGame = await window.oasis.invoke<GameModeStatusLike>(
            OASIS_IPC.gameMode.getStatus,
          );
          if (!disposed && initialGame) {
            setGameModeStatus(initialGame);
          }
        } catch {
          // Ignore transient module shutdown race.
        }
      }
    };

    void loadInitial();

    const unsubs = [
      window.oasis.on(OASIS_IPC.tabs.changed, (nextTabs) => {
        setTabs(nextTabs as TabState[]);
      }),
      window.oasis.on(OASIS_IPC.settings.changed, (nextSettings) => {
        setSettings(nextSettings as OasisSettings);
      }),
      window.oasis.on(OASIS_IPC.modules.changed, (nextModules) => {
        setModules(nextModules as ModuleStatus[]);
      }),
      window.oasis.on(OASIS_IPC.ui.uiStateChanged, (nextUi) => {
        setUiState(nextUi as UiWindowState);
      }),
      window.oasis.on(OASIS_IPC.nav.bookmarksChanged, (nextBookmarks) => {
        setBookmarks(nextBookmarks as BookmarkItem[]);
      }),
      window.oasis.on(OASIS_IPC.nav.historyChanged, (nextHistory) => {
        setHistory(nextHistory as HistoryEntry[]);
      }),
      window.oasis.on(OASIS_IPC.nav.downloadsChanged, (nextDownloads) => {
        setDownloads(nextDownloads as DownloadItemState[]);
      }),
      window.oasis.on(OASIS_IPC.nav.focusAddress, () => {
        setFocusAddressSignal((n) => n + 1);
      }),
      window.oasis.on(OASIS_IPC.nav.openBookmarks, () => {
        setLibraryTab('bookmarks');
        setModulesOpen(false);
        setSettingsOpen(false);
        setLibraryOpen(true);
      }),
      window.oasis.on(OASIS_IPC.nav.openHistory, () => {
        setLibraryTab('history');
        setModulesOpen(false);
        setSettingsOpen(false);
        setLibraryOpen(true);
      }),
      window.oasis.on(OASIS_IPC.nav.openDownloads, () => {
        setLibraryTab('downloads');
        setModulesOpen(false);
        setSettingsOpen(false);
        setLibraryOpen(true);
      }),
      window.oasis.on(OASIS_IPC.bypass.statusChanged, (nextVpn) => {
        setVpnStatus(nextVpn as VpnStatusState);
      }),
      window.oasis.on(OASIS_IPC.gameMode.statusChanged, (payload) => {
        if (typeof payload === 'object' && payload !== null) {
          setGameModeStatus(payload as GameModeStatusLike);
        }
      }),
    ];

    return () => {
      disposed = true;
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, []);

  const activeTab = tabs.find((t) => t.active) ?? tabs[0] ?? null;
  const isTablo = !activeTab || activeTab.url === TABLO_URL;
  const isBookmarked = Boolean(
    activeTab && !isTablo && bookmarks.some((b) => b.url === activeTab.url),
  );

  const ruCertsEnabled = Boolean(
    modules.find((m) => m.id === 'ru-certs')?.active ?? settings.enabledModules['ru-certs'],
  );
  const vaultEnabled = Boolean(
    modules.find((m) => m.id === 'password-vault')?.active ??
      settings.enabledModules['password-vault'],
  );
  const gameModeModule = modules.find((m) => m.id === 'game-mode');
  const gameModeEnabled = Boolean(gameModeModule?.active && gameModeStatus?.enabled);
  const gameModeActive = Boolean(gameModeModule?.active || gameModeEnabled);
  const showGameModeHud =
    gameModeEnabled && (uiState.topChromeHidden || uiState.fullscreen);

  const handleNavigate = useCallback((input: string): void => {
    void window.oasis.invoke(OASIS_IPC.nav.go, input);
  }, []);

  const handleOpenInNewTab = useCallback((input: string, activate = true): void => {
    void window.oasis.invoke(OASIS_IPC.tabs.create, input, activate);
  }, []);

  const handleOpenOrFocusAppTab = useCallback(
    (url: string): void => {
      const targetHost = getNormalizedHost(url);
      if (targetHost) {
        const existing = tabs.find((tab) => {
          const tabHost = getNormalizedHost(tab.url);
          return tabHost === targetHost || Boolean(tabHost && tabHost.endsWith(`.${targetHost}`));
        });
        if (existing) {
          void window.oasis.invoke(OASIS_IPC.tabs.activate, existing.id);
          return;
        }
      }
      void window.oasis.invoke(OASIS_IPC.tabs.create, url, true);
    },
    [tabs],
  );

  const handleToggleQuickRail = useCallback((): void => {
    void window.oasis.invoke(OASIS_IPC.ui.setQuickRail, !uiState.quickRailOpen);
  }, [uiState.quickRailOpen]);

  const handleReopenClosedTab = useCallback(async (): Promise<void> => {
    await window.oasis.invoke(OASIS_IPC.tabs.reopenClosed);
    void refreshResourceStats();
  }, [refreshResourceStats]);

  const handleCloseDuplicateTabs = useCallback(async (): Promise<number> => {
    const count = await window.oasis.invoke<number>(OASIS_IPC.tabs.closeDuplicates);
    void refreshResourceStats();
    return count;
  }, [refreshResourceStats]);

  const handleSuspendBackgroundTabs = useCallback(async (): Promise<number> => {
    const candidates = tabs.filter(
      (t) => !t.active && !t.pinned && t.url !== TABLO_URL && !t.suspended,
    );
    const results = await Promise.all(
      candidates.map((t) => window.oasis.invoke<boolean>(OASIS_IPC.tabs.suspendOne, t.id)),
    );
    const count = results.filter(Boolean).length;
    void refreshResourceStats();
    return count;
  }, [refreshResourceStats, tabs]);

  const handleClearCache = useCallback(async (): Promise<void> => {
    await window.oasis.invoke(OASIS_IPC.ui.clearCache);
    void refreshResourceStats();
  }, [refreshResourceStats]);

  const handleOpenManyTabs = useCallback(
    async (urls: string[]): Promise<void> => {
      await window.oasis.invoke(OASIS_IPC.tabs.openMany, urls);
      void refreshResourceStats();
    },
    [refreshResourceStats],
  );

  const handleToggleSidebarPanel = useCallback(
    (panel: SidebarPanelId): void => {
      const shouldClose = uiState.sidebarOpen && uiState.activePanel === panel;
      void window.oasis.invoke(OASIS_IPC.ui.sidebarToggle, !shouldClose, panel);
    },
    [uiState.activePanel, uiState.sidebarOpen],
  );

  const handleToggleSound = useCallback((soundId: NatureSoundId): void => {
    const next = natureAudio.toggle(soundId);
    setActiveSound(next);
  }, []);

  const handleChangeSoundVolume = useCallback((volume: number): void => {
    setSoundVolume(volume);
    natureAudio.setVolume(volume);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<OasisSettings>): void => {
    void window.oasis.invoke(OASIS_IPC.settings.update, patch);
  }, []);

  const handleSetDimLevel = useCallback((level: number): void => {
    void window.oasis.invoke(OASIS_IPC.ui.focusSetDim, level);
  }, []);

  const handleToggleGameMode = useCallback((): void => {
    if (gameModeModule && !gameModeModule.active) {
      void window.oasis
        .invoke(OASIS_IPC.modules.setEnabled, 'game-mode', true)
        .then(() => window.oasis.invoke(OASIS_IPC.ui.sidebarToggle, true, 'game-mode'));
    } else {
      handleToggleSidebarPanel('game-mode');
    }
  }, [gameModeModule, handleToggleSidebarPanel]);

  const handleExitGameMode = useCallback(async (): Promise<void> => {
    setGameModeExitBusy(true);
    try {
      const next = await window.oasis.invoke<GameModeStatusLike>(OASIS_IPC.gameMode.toggle, {
        enabled: false,
      });
      if (next) {
        setGameModeStatus(next);
      }
    } finally {
      setGameModeExitBusy(false);
    }
  }, []);

  const handleSaveTiles = useCallback((tiles: TabloTile[]): void => {
    void window.oasis.invoke(OASIS_IPC.settings.tabloTilesUpdate, tiles);
  }, []);

  const handleToggleModule = useCallback(
    async (id: OasisModuleId, enabled: boolean): Promise<void> => {
      await window.oasis.invoke(OASIS_IPC.modules.setEnabled, id, enabled);
    },
    [],
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Compact Game Mode HUD strip (stays visible & clickable above fullscreen WebContentsView) */}
      {showGameModeHud && (
        <GameModeHud
          fps={gameModeStatus?.metrics?.fps ?? null}
          rssMb={gameModeStatus?.metrics?.rssMb ?? null}
          suspendedTabs={gameModeStatus?.metrics?.suspendedTabs ?? 0}
          busy={gameModeExitBusy}
          onExit={() => void handleExitGameMode()}
        />
      )}

      {/* Top chrome or slim Focus exit strip */}
      {!showGameModeHud && !uiState.fullscreen && uiState.topChromeHidden && uiState.focusModeActive && (
        <FocusExitPill
          dimLevel={settings.focusDimLevel}
          activeSound={activeSound}
          onExit={() => void window.oasis.invoke(OASIS_IPC.ui.focusToggle, false)}
          onChangeDimLevel={handleSetDimLevel}
          onToggleSound={() => handleToggleSound(activeSound ?? 'rain')}
        />
      )}

      {!showGameModeHud && !uiState.fullscreen && !uiState.topChromeHidden && (
        <header className="shrink-0">
          <TabBar
            tabs={tabs}
            focusModeActive={uiState.focusModeActive}
            gameModeActive={gameModeActive}
            quickRailOpen={uiState.quickRailOpen}
            allTabsOpen={allTabsOpen}
            themePopoverOpen={themePopoverOpen}
            onToggleQuickRail={handleToggleQuickRail}
            onCreateTab={() => void window.oasis.invoke(OASIS_IPC.tabs.create, TABLO_URL, true)}
            onOpenUrlInNewTab={(url) => void window.oasis.invoke(OASIS_IPC.tabs.create, url, true)}
            onCreateTabAfter={(afterId) =>
              void window.oasis.invoke(OASIS_IPC.tabs.createAfter, afterId, TABLO_URL, true)
            }
            onDuplicateTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.duplicate, id)}
            onReopenClosedTab={() => void handleReopenClosedTab()}
            onActivateTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.activate, id)}
            onCloseTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.close, id)}
            onCloseOtherTabs={(keepId) =>
              void window.oasis.invoke(OASIS_IPC.tabs.closeOthers, keepId)
            }
            onCloseTabsToRight={(fromId) =>
              void window.oasis.invoke(OASIS_IPC.tabs.closeRight, fromId)
            }
            onTogglePinTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.pin, id)}
            onToggleMuteTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.mute, id)}
            onSuspendTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.suspendOne, id)}
            onReorderTabs={(fromId, toId) =>
              void window.oasis.invoke(OASIS_IPC.tabs.reorder, fromId, toId)
            }
            onToggleAllTabs={() => {
              setThemePopoverOpen(false);
              setAllTabsOpen((prev) => !prev);
            }}
            onToggleThemePopover={() => {
              setAllTabsOpen(false);
              setThemePopoverOpen((prev) => !prev);
            }}
            onToggleFocus={() => void window.oasis.invoke(OASIS_IPC.ui.focusToggle)}
            onToggleGameMode={handleToggleGameMode}
            onMenuOpenChange={setTabContextMenuOpen}
          />
          <AddressBar
            activeTab={activeTab}
            searchEngine={settings.searchEngine}
            isBookmarked={isBookmarked}
            sidebarOpen={uiState.sidebarOpen}
            activePanel={uiState.activePanel}
            focusAddressSignal={focusAddressSignal}
            vpnStatus={vpnStatus}
            ruCertsEnabled={ruCertsEnabled}
            vaultEnabled={vaultEnabled}
            gameModeActive={gameModeActive}
            onNavigate={handleNavigate}
            onOpenInNewTab={(input) => handleOpenInNewTab(input, true)}
            onBack={() => void window.oasis.invoke(OASIS_IPC.nav.back)}
            onForward={() => void window.oasis.invoke(OASIS_IPC.nav.forward)}
            onReload={() => void window.oasis.invoke(OASIS_IPC.nav.reload)}
            onStop={() => void window.oasis.invoke(OASIS_IPC.nav.stop)}
            onHome={() => handleNavigate(TABLO_URL)}
            onToggleBookmark={() => {
              if (activeTab && !isTablo) {
                void window.oasis.invoke(OASIS_IPC.nav.bookmarkToggle, {
                  url: activeTab.url,
                  title: activeTab.title,
                  favicon: activeTab.favicon,
                });
              }
            }}
            onChangeSearchEngine={(engine: SearchEngineId) =>
              handleUpdateSettings({ searchEngine: engine })
            }
            onToggleSidebarPanel={handleToggleSidebarPanel}
            onOpenLibrary={() => {
              setAllTabsOpen(false);
              setThemePopoverOpen(false);
              setModulesOpen(false);
              setSettingsOpen(false);
              setLibraryOpen(true);
            }}
            onOpenModules={() => {
              setAllTabsOpen(false);
              setThemePopoverOpen(false);
              setLibraryOpen(false);
              setSettingsOpen(false);
              setModulesOpen(true);
            }}
            onOpenSettings={() => {
              setAllTabsOpen(false);
              setThemePopoverOpen(false);
              setLibraryOpen(false);
              setModulesOpen(false);
              setSettingsOpen(true);
            }}
            onMenuOpenChange={setEngineMenuOpen}
          />
        </header>
      )}

      {/* Main content area + optional left quick rail & right sidebar */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!showGameModeHud && !uiState.fullscreen && !uiState.topChromeHidden && uiState.quickRailOpen && (
          <QuickSidebarRail
            activeUrl={activeTab?.url}
            sidebarOpen={uiState.sidebarOpen}
            activePanel={uiState.activePanel}
            activeSound={activeSound}
            themePopoverOpen={themePopoverOpen}
            onGoHome={() => handleNavigate(TABLO_URL)}
            onOpenAppTab={handleOpenOrFocusAppTab}
            onToggleSidebarPanel={handleToggleSidebarPanel}
            onToggleSound={() => handleToggleSound(activeSound ?? 'rain')}
            onToggleThemePopover={() => {
              setAllTabsOpen(false);
              setThemePopoverOpen((prev) => !prev);
            }}
            onOpenSettings={() => {
              setAllTabsOpen(false);
              setThemePopoverOpen(false);
              setLibraryOpen(false);
              setModulesOpen(false);
              setSettingsOpen(true);
            }}
          />
        )}

        <main className="relative min-w-0 flex-1 overflow-hidden">
          {isTablo ? (
            <ZenTablo
              searchEngine={settings.searchEngine}
              tiles={settings.tabloTiles}
              modules={modules}
              activeSound={activeSound}
              soundVolume={soundVolume}
              onNavigate={handleNavigate}
              onOpenInNewTab={handleOpenInNewTab}
              onSaveTiles={handleSaveTiles}
              onToggleSound={handleToggleSound}
              onChangeSoundVolume={handleChangeSoundVolume}
              onOpenModules={() => setModulesOpen(true)}
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center text-xs"
              style={{ color: 'var(--oasis-text-subtle)', background: 'var(--oasis-bg)' }}
            >
              {/* WebContentsView for the active web tab is layered directly over this region */}
            </div>
          )}
        </main>

        {uiState.sidebarOpen && (
          <SidebarHost
            activePanel={uiState.activePanel}
            modules={modules}
            activeUrl={isTablo ? undefined : activeTab?.url}
            activeTitle={isTablo ? undefined : activeTab?.title}
            onSelectPanel={(panel) =>
              void window.oasis.invoke(OASIS_IPC.ui.sidebarToggle, true, panel)
            }
            onToggleModule={handleToggleModule}
            onOpenSettings={() => {
              setLibraryOpen(false);
              setModulesOpen(false);
              setSettingsOpen(true);
            }}
            onClose={() => void window.oasis.invoke(OASIS_IPC.ui.sidebarToggle, false)}
          />
        )}
      </div>

      {/* Popovers & Modals (hide native tab WebContentsView automatically via uiOverlayOpen) */}
      {allTabsOpen && (
        <AllTabsPopover
          tabs={tabs}
          stats={resourceStats}
          onActivateTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.activate, id)}
          onCloseTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.close, id)}
          onReopenClosed={handleReopenClosedTab}
          onCloseDuplicates={handleCloseDuplicateTabs}
          onSuspendBackground={handleSuspendBackgroundTabs}
          onClearCache={handleClearCache}
          onOpenMany={handleOpenManyTabs}
          onClose={() => setAllTabsOpen(false)}
        />
      )}

      {themePopoverOpen && (
        <ThemeQuickPopover
          activeTheme={settings.theme}
          customAccentColor={settings.customAccentColor}
          onSelectTheme={(theme: OasisThemeId) => handleUpdateSettings({ theme })}
          onChangeCustomAccent={(hex) => handleUpdateSettings({ customAccentColor: hex })}
          onClose={() => setThemePopoverOpen(false)}
        />
      )}

      {modulesOpen && (
        <ModuleManagerModal
          modules={modules}
          onToggleModule={handleToggleModule}
          onClose={() => setModulesOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          activeSound={activeSound}
          soundVolume={soundVolume}
          onUpdateSettings={handleUpdateSettings}
          onSetDimLevel={handleSetDimLevel}
          onToggleSound={handleToggleSound}
          onChangeSoundVolume={handleChangeSoundVolume}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {libraryOpen && (
        <LibraryModal
          activeTab={libraryTab}
          bookmarks={bookmarks}
          history={history}
          downloads={downloads}
          onSelectTab={setLibraryTab}
          onOpenUrl={(url) => handleNavigate(url)}
          onRemoveBookmark={(item) =>
            void window.oasis.invoke(OASIS_IPC.nav.bookmarkToggle, {
              url: item.url,
              title: item.title,
            })
          }
          onClearHistory={() => void window.oasis.invoke(OASIS_IPC.nav.clearHistory)}
          onOpenDownloadFolder={(filePath) =>
            void window.oasis.invoke(OASIS_IPC.nav.openDownloadFolder, filePath)
          }
          onClose={() => setLibraryOpen(false)}
        />
      )}
    </div>
  );
}
