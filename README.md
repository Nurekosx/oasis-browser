# Браузер «Оазис»

Спокойный, модульный и кастомизируемый браузер для Windows на базе **Electron + React/TypeScript** с переводом текста/картинок/видео (VOT), подключаемыми ИИ-агентами (`Tooken Club`, LM Studio, Ollama и др.), параметрами для России (сертификаты Минцифры + умный обход с автоотключением при VPN), защищённым «Сейфом паролей» и игровым режимом для тяжёлых HTML5/WebGL-приложений.

> Старый C#-прототип (WinForms + WebView2) сохранён без изменений как референс в `Documents/Codex/2026-12-22/new-chat-2/outputs/Oasis`.

## Документация проекта
- [AGENTS.md](AGENTS.md) — правила разработки, безопасности и сети для всех агентов.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — структура каталогов, `BaseWindow` + `WebContentsView`, контракт `IOasisModule`.
- [docs/MODULES_SPEC.md](docs/MODULES_SPEC.md) — полная спецификация всех 8 модулей.
- [docs/ROADMAP.md](docs/ROADMAP.md) — план разработки на 6 этапов.

## Настроенная команда агентов (`oasis-dev-team`)
Плагин расположен в `C:\Users\klyue_nvhpfxu\.gemini\config\plugins\oasis-dev-team\`:
- **`oasis-orchestrator`** (скилл) — ведёт поэтапную разработку по `ROADMAP.md` и бережёт лимиты.
- **`oasis-core-ui`** — ядро Electron/React, вкладки, менеджер модулей, «Табло», режим фокуса, AdBlock и сборка `.exe`.
- **`oasis-ai-agents`** — боковая панель ИИ, пресет `Tooken Club` (все эндпоинты), LM Studio/Ollama и активный DOM-агент с подтверждением.
- **`oasis-translator`** — перевод выделения/страницы, OCR картинок (`tesseract.js` / Vision) и закадровый перевод видео (`@vot.js`).
- **`oasis-network-ru`** — детектор VPN (с исключением `Radmin VPN`), гибридный обход и изолированные сертификаты Минцифры РФ.
- **`oasis-vault-gamemode`** — анти-стиллерный «Сейф паролей» (`scrypt` + `AES-256-GCM`) и игровой режим HTML5/WebGL/WASM с локальным сервером COOP/COEP.

## Как продолжать работу с минимальным расходом лимитов
1. Откройте папку `C:\Users\klyue_nvhpfxu\.gemini\antigravity\scratch\oasis-browser` как активный workspace в Antigravity.
2. В новой сессии отправьте одну строку:
   - `Продолжи разработку браузера Оазис со следующего этапа по ROADMAP.md`
3. Делайте **один этап за сессию**. Если чат разрастётся — используйте `/compact`. Если захотите запустить несколько независимых модулей сразу при большом запасе лимитов — `/teamwork`.
