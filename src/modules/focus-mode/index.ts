import type { ITabController, IWindowController } from '../../shared/host-contracts.ts';
import type {
  IOasisModule,
  ModuleStatus,
  OasisModuleContext,
} from '../../shared/module-contract.ts';

const FOCUS_DIM_CSS_KEY = 'focus-mode:dim';

export interface FocusModeDeps {
  tabs: ITabController;
  window: IWindowController;
  getDimLevel: () => number;
  setDimLevel: (level: number) => void;
  onActiveChange?: (active: boolean) => void;
}

export interface FocusModeModule extends IOasisModule {
  applyDimLevel(level: number): Promise<void>;
}

function buildDimCss(level: number): string {
  const clamped = Math.max(0, Math.min(0.6, level));
  const brightness = (1 - clamped * 0.65).toFixed(3);
  const sepia = (clamped * 0.28).toFixed(3);
  const contrast = (1 - clamped * 0.1).toFixed(3);

  return `
html {
  filter: brightness(${brightness}) sepia(${sepia}) contrast(${contrast}) !important;
  transition: filter 180ms ease !important;
}
img, video, canvas, picture {
  filter: brightness(${(1 + clamped * 0.08).toFixed(3)}) !important;
}
`;
}

export function createFocusModeModule(deps: FocusModeDeps): FocusModeModule {
  let active = false;

  const syncDimCss = async (level: number): Promise<void> => {
    const clamped = Math.max(0, Math.min(0.6, level));
    if (!active || clamped <= 0.001) {
      await deps.tabs.removeCssFromActiveTab(FOCUS_DIM_CSS_KEY);
      return;
    }
    await deps.tabs.insertCssInActiveTab(FOCUS_DIM_CSS_KEY, buildDimCss(clamped));
  };

  const cleanup = async (): Promise<void> => {
    active = false;
    deps.onActiveChange?.(false);
    deps.window.setTopChromeHidden(false);
    await deps.tabs.removeCssFromActiveTab(FOCUS_DIM_CSS_KEY);
  };

  return {
    id: 'focus-mode',
    title: 'Режим фокуса и чтения',
    description:
      'Скрывает лишние панели в 1 клик, мягко приглушает яркие сайты и включает офлайн-звуки природы.',
    defaultEnabled: false,

    async activate(ctx: OasisModuleContext): Promise<void> {
      active = true;
      deps.onActiveChange?.(true);
      deps.window.setTopChromeHidden(true);

      const level = deps.getDimLevel();
      if (level > 0.001) {
        await syncDimCss(level);
      }

      const loadedSub = deps.tabs.onTabLoaded(() => {
        if (active && deps.getDimLevel() > 0.001) {
          void syncDimCss(deps.getDimLevel());
        }
      });

      ctx.registerDisposable(loadedSub);
      ctx.registerDisposable({
        dispose: async (): Promise<void> => {
          await cleanup();
        },
      });
    },

    async deactivate(): Promise<void> {
      await cleanup();
    },

    async applyDimLevel(level: number): Promise<void> {
      const clamped = Math.max(0, Math.min(0.6, level));
      deps.setDimLevel(clamped);
      await syncDimCss(clamped);
    },

    getStatus(): ModuleStatus {
      const dimPercent = Math.round(Math.max(0, Math.min(0.6, deps.getDimLevel())) * 100);
      return {
        id: 'focus-mode',
        enabled: active,
        active,
        summary: active
          ? dimPercent > 0
            ? `Активен · приглушение ${dimPercent}%`
            : 'Активен · чистый экран'
          : 'Отключён',
      };
    },
  };
}
