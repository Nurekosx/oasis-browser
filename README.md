# Браузер «Оазис» (v0.1.0)

Спокойный, модульный и кастомизируемый браузер для Windows x64 на базе **Electron 45 + React 19 + TypeScript + Tailwind CSS 4**.

> Старый C#-прототип (WinForms + WebView2) сохранён без изменений как референс в `Documents/Codex/2026-12-22/new-chat-2/outputs/Oasis`.

## Запуск готового браузера
- Запустите [`Запустить Оазис.cmd`](Запустить%20Оазис.cmd) или напрямую [`release/win-unpacked/Oasis.exe`](release/win-unpacked/Oasis.exe).
- Для запуска из исходников (dev-режим): `npm run dev`.
- Для пересборки:
  - `npm run typecheck` — проверка типов TypeScript
  - `npm test` — прогон всех 5 тестовых наборов (`37/37` тестов)
  - `npm run build` — сборка через `electron-vite`
  - `npm run dist:win` — упаковка Windows x64 в `release/win-unpacked/Oasis.exe`

## Реализованные модули (8 из 8, с реальной выгрузкой из памяти)
1. **`focus-mode`** — скрытие верхней панели, тёплый антибликовый фильтр и офлайн-синтезатор звуков природы на `Web Audio API` (дождь, ветер, ручей, розовый шум).
2. **`ai-agents`** — боковая панель ИИ с контекстом вкладки, шифрованием ключей через `safeStorage` (DPAPI), полным пресетом **`Tooken Club`** (`https://tooken.club/v1`: `/models`, `/chat/completions` SSE, `/responses`, `/messages`, `/images/generations`, `/images/edits`), `LM Studio` / `Ollama` / `OpenAI` / `Gemini` / `DeepSeek`, быстрыми веб-чатами и активным DOM-агентом с обязательным подтверждением каждого действия.
3. **`translator`** — всплывающий Shadow DOM-перевод выделенного текста, пакетный перевод страницы с возвратом оригинала, локальный офлайн OCR картинок (`tesseract.js` v7 + `@tesseract.js-data/rus`/`eng`) + опциональный Vision OCR, закадровый перевод и субтитры видео на `@vot.js/node` + `@vot.js/core` с автоприглушением оригинала.
4. **`ru-certs`** — встроенные официальные сертификаты НУЦ Минцифры РФ (`resources/certs/`), криптографическая проверка цепочек в `session.setCertificateVerifyProc` через `crypto.X509Certificate` (без слепого обхода TLS), диагностика `Cert:\CurrentUser\Root`, проверка Госуслуг и банков РФ, опциональная установка в Windows с подтверждением.
5. **`bypass`** — умный детектор VPN (раз в 3 сек.), который **игнорирует локальные LAN-адаптеры** (`Radmin VPN`, `Hamachi`, `ZeroTier`) и распознаёт интернет-VPN (`StealthSurf*` / `Wintun`, `WireGuard`, `TAP` и др.), автоматически ставя обход (PAC/прокси/управляемый `ciadpi.exe`/`byedpi`) на паузу при активном VPN. Домены `.ru`, `.рф`, Госуслуги и банки всегда идут `DIRECT`.
6. **`password-vault`** — анти-стиллерный «Сейф паролей Оазиса» (`vault.oasis.enc`, `crypto.scrypt` `N=32768,r=8,p=1` + `AES-256-GCM`, привязка к устройству через HKDF + `safeStorage`, автоблокировка с затиранием ключей `Buffer.fill(0)`, ручное автозаполнение строго по точному `origin`, генератор паролей). Стандартное сохранение паролей Chromium отключено.
7. **`game-mode`** — GPU-флаги Chromium (WebGPU, WebGL2, zero-copy, OOP rasterization), заморозка неактивных вкладок и временная пауза фоновых модулей, блокировка случайного `Ctrl+W`, верхний HUD FPS/RAM и встроенный локальный HTTP-сервер (`127.0.0.1`) с `COOP`/`COEP` (`SharedArrayBuffer`) и `.wasm.br`/`.js.gz` MIME для локальных Unity WebGL / Godot 4 / WASM игр.
8. **`adblock`** — лёгкий фильтр рекламных и трекерных доменов через `webRequest` с белым списком и полным отключением.

## Документация проекта
- [AGENTS.md](AGENTS.md) — правила стека, безопасности и сети.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — архитектура `BaseWindow` + `WebContentsView` и контракт `IOasisModule`.
- [docs/MODULES_SPEC.md](docs/MODULES_SPEC.md) — полная спецификация модулей.
- [docs/ROADMAP.md](docs/ROADMAP.md) — журнал выполненных этапов (1–6).
