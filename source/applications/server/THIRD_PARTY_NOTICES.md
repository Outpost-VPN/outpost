# Third-party notices

Outpost распространяется по AGPL-3.0-only. Следующие непосредственно используемые проекты сохраняют собственные лицензии и copyright notices:

| Компонент | Версия в v1 | Лицензия |
|---|---:|---|
| Bun | 1.4.2 (release runner) | MIT |
| Imba | 2.0.0 nightly | MIT |
| bimba-cli | 0.11.1 | MIT |
| CodeMirror (`codemirror`, `@codemirror/*`) | 6.0.2 | MIT |
| protobufjs | 7.6.6 | BSD-3-Clause |
| Model Context Protocol TypeScript SDK | 1.30.0 | MIT |
| Phosphor Icons Web | 2.1.2 | MIT |
| SimpleWebAuthn Server | 13.3.2 | MIT |
| node-qrcode | 1.5.4 | MIT |
| yaml | 2.9.0 | ISC |
| Zod | 4.4.3 | MIT |
| TypeScript | 5.9.3 | Apache-2.0 |
| age Go library / CLI | 1.3.1 | BSD-3-Clause |
| Hysteria 2 | 2.13.0 | MIT |
| Xray-core | 26.7.28 (upstream prerelease) | MPL-2.0 |
| Nginx | Ubuntu 24.04 package | BSD-2-Clause |
| Certbot | official snap, 5.4+ | Apache-2.0 |
| SagerNet sing-geosite rule sets | exact upstream commit in each `sources.json` | GPL-3.0-or-later |
| SagerNet sing-geoip rule sets | exact upstream commit in each `sources.json` | GPL-3.0-or-later |

GeoIP/Geosite data is published in a separately signed Outpost bundle. Every bundle contains the exact upstream repository and commit, the upstream license texts, and its own third-party notice. Production bundles include binaries and assets according to their upstream licenses. Full transitive dependency texts are available in the source packages and must accompany any redistributed bundle where required.

Additional runtimes are pinned in `source/applications/agent/internal/policy/engines.json`. Mihomo and
sing-box are downloaded directly from their official releases after SHA-256
verification; their upstream repositories retain their license notices:
https://github.com/MetaCubeX/mihomo and https://github.com/SagerNet/sing-box.

The signed Outpost archive bundles the unmodified amneziawg-go 3.1.20260828
runtime and amneziawg-tools 3.1.20260812. Their upstream LICENSE/COPYING,
SHA-pinned source archives and build provenance are included alongside the
binaries in the release bundle. Exact commits and source digests are pinned in
`workspace/releases/amneziawg-sources.json` (built by `workspace/releases/build-amneziawg.ts`). No kernel module is distributed.

## Server Engine Logos

Third-party logos stored in `source/applications/panel/assets/engines/` are used solely for visual identification of supported server engines in the Outpost panel. All names, trademarks, and logos remain the property of their respective projects and maintainers, and are not relicensed under Outpost's software license.

| File | Upstream project | Official repository |
|---|---|---|
| `hysteria.svg` | Hysteria 2 | https://github.com/HyNetworks/hysteria |
| `xray.svg` | Xray-core | https://github.com/XTLS/Xray-core |
| `mihomo.jpg` | Mihomo | https://github.com/MetaCubeX/mihomo |
| `amneziawg.svg` | AmneziaWG | https://github.com/amnezia-vpn/amneziawg-go · https://github.com/amnezia-vpn/amneziawg-tools |

Repository references match `source/applications/agent/internal/policy/engines.json` and `workspace/releases/amneziawg-sources.json`. There is no separate `sing-box` file in `source/applications/panel/assets/engines/`; in `source/applications/panel/src/shell.imba`, `sing-box` reuses `source/applications/panel/assets/apps/sing-box.svg` (https://github.com/SagerNet/sing-box).

## Client Application Icons

Third-party icons stored in `source/applications/panel/assets/apps/` are included solely to identify compatible client applications in the subscription catalog and Outpost panel. All icons, names, and trademarks belong to their respective authors and projects, and are not relicensed under Outpost's software license.

| File | Application | Official repository / store URL |
|---|---|---|
| `clash-meta.svg` | Clash Meta for Android | https://github.com/MetaCubeX/ClashMetaForAndroid |
| `clash-mi.png` | Clash Mi | https://github.com/KaringX/clashmi · https://apps.apple.com/us/app/clash-mi/id6744321968 |
| `clash-party.svg` | Clash Party | https://github.com/mihomo-party-org/clash-party |
| `clash-verge-rev.png` | Clash Verge Rev | https://github.com/clash-verge-rev/clash-verge-rev |
| `everywhere.jpg` | Everywhere Proxy | https://apps.apple.com/us/app/everywhere-proxy/id6766003090 |
| `flclash.png` | FlClash | https://github.com/chen08209/FlClash |
| `happ.jpg` | Happ | https://github.com/Happ-proxy/happ-desktop · https://apps.apple.com/us/app/happ-proxy-utility/id6504287215 · https://play.google.com/store/apps/details?id=com.happproxy |
| `incy.jpg` | INCY | https://apps.apple.com/ru/app/incy/id6756943388 |
| `sing-box.svg` | sing-box | https://github.com/SagerNet/sing-box · https://sing-box.sagernet.org/clients/android/ · https://sing-box.sagernet.org/clients/apple/ · https://apps.apple.com/us/app/sing-box-mt/id6785326793 · https://sing-box.sagernet.org/clients/desktop/ |
| `stash.svg` | Stash | https://apps.apple.com/ru/app/stash-rule-based-proxy/id1596063349 |
| `v2rayn.png` | v2rayN | https://github.com/2dust/v2rayN |
| `v2rayng.png` | v2rayNG | https://github.com/2dust/v2rayNG |

These URLs correspond to the client entries defined in `source/packages/core/subscriptions/catalog.ts`.

## Outpost-Bundled Panel Visual Assets

The following visual asset directories contain bundled panel visuals distributed with Outpost under its repository terms:

- `source/applications/panel/assets/brand/` (`brand-mark.png`, `brand-mark-source.png`)
- `source/applications/panel/assets/avatars/` (222 AVIF files: `avatar-1.avif`–`avatar-219.avif`, `avatar-current.avif`, `avatar-group.avif`, `avatar-person.avif`)
- `source/applications/panel/assets/devices/` (`device-computer-v1.png`, `device-other-v1.png`, `device-phone-v1.png`, `device-tablet-v1.png`, `device-television-v1.png`, `device-vr-v1.png`)
