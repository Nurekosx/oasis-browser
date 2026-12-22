# Архитектура браузера «Оазис»

Документ фиксирует общую архитектуру приложения на **Electron 45 + React 19 + TypeScript + Tailwind CSS 4**, чтобы агенты не перепроектировали каркас на каждом этапе.

## 1. Структура каталогов (создаётся на Этапе 1)

```text
oasis-browser/
├── AGENTS.md
├── README.md
├── docs/
│   ├── ARCHITECTURE.md
│   ├── MODULES_SPEC.md
│   └── ROADMAP.md
├── resources/
│   └── certs/                    # Официальные зашитые сертификаты НУЦ Минцифры РФ
│       ├── Russian_Trusted_Root_CA.pem
│       └── Russian_Trusted_Sub_CA.pem
├── src/
│   ├── shared/                   # Общие контракты Main / Preload / Renderer
│   │   ├── types.ts
│   │   ├── ipc-channels.ts
│   │   └── module-contract.ts
│   ├── main/                     # Главный процесс Electron
│   │   ├── index.ts
│   │   ├── window-manager.ts
│   │   ├── tab-manager.ts
│   │   ├── module-manager.ts
│   │   ├── ipc-router.ts
│   │   └── storage.ts
│   ├── preload/                  # Мосты безопасности
│   │   ├── ui-preload.ts         # Только для доверенного Chrome UI
│   │   └── tab-preload.ts        # Минимальный мост для веб-вкладок (Shadow DOM оверлеи)
│   ├── renderer/                 # React + Tailwind UI оболочки браузера
│   │   ├── components/
│   │   │   ├── TabBar.tsx
│   │   │   ├── AddressBar.tsx
│   │   │   ├── ZenTablo.tsx
│   │   │   ├── SidebarHost.tsx
│   │   │   ├── SettingsModal.tsx
│   │   │   ├── ModuleManager.tsx
│   │   │   └── GameModeHud.tsx
│   │   └── themes/
│   └── modules/                  # Изолированные подключаемые модули
│       ├── ai-agents/
│       ├── translator/
│       ├── bypass/
│       ├── ru-certs/
│       ├── password-vault/
│       ├── game-mode/
│       ├── focus-mode/
│       └── adblock/
└── package.json
```

## 2. Компоновка окна (`BaseWindow` + `WebContentsView`)

- Единственное главное окно `BaseWindow` содержит:
  1. **Chrome UI (`WebContentsView`)** — доверенный интерфейс React (панель вкладок, адресная строка, бейджи статусов VPN/Сертификатов/Игрового режима, выдвижная правая боковая панель, модальные окна настроек и менеджера модулей).
  2. **Контентные вкладки (`WebContentsView[]`)** — по одному экземпляру на вкладку. Показывается только активная вкладка (плюс опциональная заморозка/выгрузка неактивных в Игровом режиме).
- Расчёт геометрии (`window-manager.ts`):
  - Обычный режим: контент начинается под верхней панелью (`topOffset`).
  - Открыта правая боковая панель (ИИ-агенты / Переводчик / Сейф паролей): ширина активной вкладки уменьшается на `sidebarWidth`.
  - Всплывающие модальные окна или «Табло»: Chrome UI поднимается на передний план либо контент скрывается (`setVisible(false)`).
  - Режим фокуса / Игровой режим: верхняя панель скрывается (доступ по краю или горячей клавише), контент занимает 100% окна.

## 3. Контракт модульности (`IOasisModule`)

Каждый модуль регистрируется в `ModuleManager` (`src/main/module-manager.ts`) и обязан соответствовать интерфейсу `src/shared/module-contract.ts`:

```ts
export type OasisModuleId =
  | 'translator'
  | 'ai-agents'
  | 'bypass'
  | 'ru-certs'
  | 'password-vault'
  | 'game-mode'
  | 'focus-mode'
  | 'adblock';

export interface Disposable {
  dispose(): void | Promise<void>;
}

export interface ModuleStatus {
  id: OasisModuleId;
  enabled: boolean;
  active: boolean;
  summary: string;
  memoryKb?: number;
  error?: string;
}

export interface OasisModuleContext {
  registerDisposable(d: Disposable): void;
  registerIpcHandle(channel: string, handler: (...args: any[]) => any): void;
  registerTimer(fn: () => void, intervalMs: number): void;
  getTabManager(): unknown;
  getWindowManager(): unknown;
  getUserDataPath(): string;
  notifyUi(event: string, payload: unknown): void;
  getSetting<T>(key: string, fallback: T): T;
  setSetting<T>(key: string, value: T): void;
}

export interface IOasisModule {
  readonly id: OasisModuleId;
  readonly title: string;
  readonly description: string;
  readonly defaultEnabled: boolean;
  activate(ctx: OasisModuleContext): Promise<void>;
  deactivate(): Promise<void>;
  getStatus(): ModuleStatus;
}
```

При вызове `deactivate()` менеджер автоматически прогоняет `DisposableStore` модуля в обратном порядке (снимает IPC-каналы, `setInterval`, перехватчики `session.webRequest`, завершает дочерние процессы и рассылает вкладкам команду убрать свои Shadow DOM элементы).

## 4. Безопасность IPC и изоляция страниц

- **`ui-preload.ts`** подключается **только** к локальному доверенному бандлу React UI. Через `contextBridge.exposeInMainWorld('oasisUI', ...)` отдаются строго типизированные вызовы.
- **`tab-preload.ts`** подключается к внешним веб-страницам с `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Он не отдаёт странице никакого привилегированного API — только слушает внутренние события от Main-процесса для отрисовки изолированных **Shadow DOM** оверлеев:
  - кнопка перевода выделенного текста;
  - кнопка OCR-перевода при наведении на изображение;
  - кнопка закадрового перевода (VOT) поверх видео;
  - явное предложение автоподстановки из разблокированного «Сейфа паролей».
- Все сетевые запросы к API ИИ, скачивание картинок для OCR и проверка TLS выполняются в **Main-процессе** (обход CORS, изоляция ключей).

## 5. Сессии и хранилище

- Данные профиля: `%APPDATA%/OasisBrowser/` (или `app.getPath('userData')`).
- `settings.json`: только нечувствительные настройки (тема, поисковик, список включённых модулей, плитки «Табло», правила обхода).
- `secrets.enc`: API-ключи провайдеров ИИ, зашифрованные через `safeStorage.encryptString()`.
- `vault.oasis.enc`: изолированный контейнер «Сейфа паролей» (`scrypt` + `AES-256-GCM`).
- Встроенный менеджер паролей Chromium и автозаполнение отключены на уровне флагов и настроек сессии.
