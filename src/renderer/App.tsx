import { useCallback, useEffect, useState } from 'react';
import { TABLO_URL } from '../shared/constants.ts';
import type {
  BookmarkItem,
  DownloadItemState,
  HistoryEntry,
  SidebarPanelId,
  UiWindowState,
} from '../shared/host-contracts.ts';
import { OASIS_IPC } from '../shared/ipc-channels.ts';
import type { ModuleStatus, OasisModuleId } from '../shared/module-contract.ts';
import { DEFAULT_OASIS_SETTINGS } from '../shared/types.ts';
import type {
  OasisSettings,
  SearchEngineId,
  TabloTile,
  TabState,
  VpnStatusState,
} from '../shared/types.ts';
import { AddressBar } from './components/AddressBar';
import { FocusExitPill } from './components/FocusExitPill';
import { GameModeHud } from './components/GameModeHud';
import { LibraryModal } from './components/LibraryModal';
import type { LibraryTabId } from './components/LibraryModal';
import { ModuleManagerModal } from './components/ModuleManagerModal';
import { SettingsModal } from './components/SettingsModal';
import { SidebarHost } from './components/SidebarHost';
import { TabBar } from './components/TabBar';
import { ZenTablo } from './components/ZenTablo';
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
  activePanel: 'ai',
  uiOverlayOpen: false,
  closeTabShortcutLocked: false,
  focusModeActive: false,
  focusDimLevel: 0,
};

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
  const [focusAddressSignal, setFocusAddressSignal] = useState(0);

  const [activeSound, setActiveSound] = useState<NatureSoundId | null>(null);
  const [soundVolume, setSoundVolume] = useState(0.25);

  const anyModalOpen = modulesOpen || settingsOpen || libraryOpen;

  // Apply active theme CSS variables to document root.
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  // Keep Main informed whenever modal overlays open/close so native tab WebContentsView hides cleanly.
  useEffect(() => {
    void window.oasis.invoke(OASIS_IPC.ui.overlayState, anyModalOpen);
  }, [anyModalOpen]);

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
            onCreateTab={() => void window.oasis.invoke(OASIS_IPC.tabs.create, TABLO_URL, true)}
            onActivateTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.activate, id)}
            onCloseTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.close, id)}
            onTogglePinTab={(id) => void window.oasis.invoke(OASIS_IPC.tabs.pin, id)}
            onReorderTabs={(fromId, toId) =>
              void window.oasis.invoke(OASIS_IPC.tabs.reorder, fromId, toId)
            }
            onToggleFocus={() => void window.oasis.invoke(OASIS_IPC.ui.focusToggle)}
            onToggleGameMode={handleToggleGameMode}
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
              setModulesOpen(false);
              setSettingsOpen(false);
              setLibraryOpen(true);
            }}
            onOpenModules={() => {
              setLibraryOpen(false);
              setSettingsOpen(false);
              setModulesOpen(true);
            }}
            onOpenSettings={() => {
              setLibraryOpen(false);
              setModulesOpen(false);
              setSettingsOpen(true);
            }}
          />
        </header>
      )}

      {/* Main content area + optional right sidebar */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main className="relative min-w-0 flex-1 overflow-hidden">
          {isTablo ? (
            <ZenTablo
              searchEngine={settings.searchEngine}
              tiles={settings.tabloTiles}
              modules={modules}
              activeSound={activeSound}
              soundVolume={soundVolume}
              onNavigate={handleNavigate}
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

      {/* Modals (hide native tab WebContentsView automatically via uiOverlayOpen) */}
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
