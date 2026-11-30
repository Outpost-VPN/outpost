# Outpost

Корневой интеграционный Git-репозиторий Outpost: серверная панель, публичный сайт,
операционные инструменты и единая архитектура Manifest.

| Каталог | Содержимое |
| --- | --- |
| `applications/server/` | Сабмодуль [Outpost Server](https://github.com/Outpost-VPN/outpost-vpn-server): Bun API/MCP, Imba-панель, CLI, Go agent и Linux release |
| `applications/website/` | Сабмодуль [публичного сайта](https://github.com/Outpost-VPN/outpost-vpn-website) |
| `manifest/infrastructure/` | Инфраструктура проверок и сборки, полевые измерения FAMLES/KinoPub ([инструкция](docs/diagnostics/FAMLES.md)) и запуск Manifest CLI |
| `manifest/releases/` | Предрелизные проверки и конфигурация релизов |
| `manifest/scenes/` | Общий локальный стенд Preview для демо-панели и публичного сайта |

Эксплуатационные ограничения и MCP-процедура описаны в [AGENTS.md](AGENTS.md).
Секреты, персональные профили и runtime data в Git не входят.

Самостоятельных общих пакетов сейчас нет; общие browser/API/CLI-контракты входят
в автономный server release. Каталог `packages/` появится при выделении такого
пакета. Документация хранится в `docs/` соответствующего репозитория и исключена
из архитектурного покрытия исходников Manifest.

## Работа с составным проектом

Открывай Manifest из этого корня. `.manifest.md` рядом с реализацией хранит
описание, стабильную идентичность и спецификацию; сабмодуль не создаёт второй
project catalog. После получения новой корневой ревизии:

```bash
git submodule update --init --recursive
bun manifest/infrastructure/check.ts
```

Локальные команды приложений запускаются из соответствующего сабмодуля:

```bash
cd applications/server
bun run dev
bun run dev:web
bun run check
```

Сервер продолжает собираться и выпускаться самостоятельно. Изменения сначала
фиксируются в нужном сабмодуле, затем обновляется его gitlink в корне. Сервер
обновляется штатным подписанным релизом через панель; публикация сайта выполняется
из `applications/website`.
