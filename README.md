# Outpost

Корневой монорепозиторий Outpost: сервер управления, веб-панель, привилегированный агент,
публичный сайт, общие пакеты и рабочая среда Manifest.

| Каталог | Содержимое |
| --- | --- |
| `source/applications/server/` | Сервер Outpost на Bun: API, раздача панели, встроенный сервер MCP и CLI-команды `outpostctl` |
| `source/applications/rules-server/` | Центральный сервер общих подписок на правила маршрутизации Outpost Rules (SQLite, WebAuthn, HTTP API, UI, MCP) |
| `source/applications/panel/` | Веб-панель на Imba (`src/`, страницы и каталог в `src/pages/`) и графические ресурсы (`assets/`) |
| `source/applications/agent/` | Привилегированный root-агент на Go (`outpost-agent`), правила разрешений и операции на хосте |
| `source/applications/website/` | Исходники публичного многоязычного статического сайта и документации Outpost |
| `source/packages/core/` | Доменное ядро `@outpost/core`: SQLite, авторизация, подключения, движки, маршруты, подписки и телеметрия |
| `source/packages/shared/` | Общий протокольный контракт `@outpost/shared`: схемы, локали, права API, совместимость клиентов |
| `source/packages/diagnostics/` | Пакет сетевой диагностики `@outpost/diagnostics`: пробы DNS/TCP/TLS/HTTP, замеры скорости и UDP relay |
| `source/packages/host/` | Окружение Linux-хоста: установка, шаблоны Nginx и движков, юниты systemd, хук сертификатов, доверенный ключ Minisign |
| `workspace/actions/` | Единые проверки и сборка, синхронизация графики панели, нативные проверки и измерения FAMLES/KinoPub |
| `workspace/releases/` | Предрелизная проверка и упаковка Linux-дистрибутива, архивов ядер и наборов правил |
| `workspace/preview/` | Общий локальный стенд Preview для демо-панели, демо-сервера правил и публичного сайта |

Эксплуатационные ограничения и MCP-процедура описаны в [AGENTS.md](AGENTS.md).
Секреты, персональные профили и рабочие данные экземпляров в Git не входят.

## Локальная разработка

Открывайте монорепозиторий в Manifest из корня проекта:

```bash
bun install --frozen-lockfile
bun workspace/actions/check.ts
bun workspace/preview/stand.ts
```

Стенд Preview открывает демо-панель на http://127.0.0.1:4329/admin/, демо-сервер правил на http://127.0.0.1:4329/rules/ и сайт на http://127.0.0.1:4329/ru/.
Пересборка интерфейсов выполняется командой `bun workspace/actions/build.ts`.
Действующий сервер обновляется штатным подписанным релизом через панель управления.
