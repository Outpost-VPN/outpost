import type { Copy } from "../content";

const copy: Copy = {
  meta: {
    title: "Outpost VPN — 部署在您自己服务器上的 VPN",
    description: "在自己的服务器上运行私密、稳定的 VPN。将 Outpost 安装到全新的 Ubuntu VPS，并连接您的设备、家人与朋友。",
  },
  nav: { features: "为什么选择 Outpost", works: "工作方式", docs: "文档", install: "安装", github: "GitHub", menu: "菜单" },
  common: { beta: "稳定版", read: "阅读文档", copy: "复制", copied: "已复制", requirements: "所需条件", language: "语言", home: "首页" },
  hero: {
    eyebrow: "人人都能理解的自托管 VPN",
    title: "您的 VPN。",
    accent: "您的服务器。",
    text: "Outpost 把一台全新的 VPS 变成手机、电脑、家人与朋友都能使用的私人连接，并提供引导式设置和清晰的控制面板。",
    primary: "安装 Outpost",
    secondary: "了解工作方式",
    note: "免费开源。您只需支付 VPS 和可选域名的费用。",
  },
  proof: ["一条命令完成安装", "五个代理引擎", "不记录浏览历史", "签名发布版本"],
  benefits: {
    eyebrow: "为什么选择 Outpost",
    title: "拥有自己的基础设施，不必承受复杂配置",
    text: "服务器始终由您掌控，繁琐的技术工作交给 Outpost。",
    items: [
      { icon: "server", title: "您自己的服务器", text: "不与陌生人共享商业 VPN 账户。连接运行在由您选择和管理的 VPS 上。" },
      { icon: "signal", title: "面向复杂网络", text: "内置 Hysteria 2（UDP）与 VLESS（TCP），并可按需启用 Mihomo、sing-box 与 AmneziaWG 3.1 提供更多独立备用路径。" },
      { icon: "link", title: "每个连接一条链接", text: "将现成配置导入兼容应用，无需手动填写协议参数和密钥。" },
      { icon: "route", title: "智能路由", text: "只让必要流量经过服务器，本地网络和可直接访问的服务保持直连。" },
      { icon: "eye", title: "不记录目标历史", text: "Outpost 统计流量总量和运行状态，但不保存访问过的网站。" },
      { icon: "panel", title: "清晰的控制面板", text: "连接、路由、健康状态、更新、备份与安全信息集中在一处。" },
    ],
  },
  steps: {
    eyebrow: "工作方式",
    title: "从空白服务器到可用连接",
    text: "无需搭建复杂的 Docker 环境，也不用手工编辑协议配置。",
    items: [
      { title: "准备一台全新 VPS", text: "需要 Ubuntu 24.04 amd64、公网 IPv4，以及空闲且开放的 TCP 80/443 与 UDP 443 端口。" },
      { title: "运行一条命令", text: "在服务商网页控制台中粘贴安装命令。引导脚本会验证发布包的签名与校验和，并完成配置。" },
      { title: "在浏览器中完成", text: "选择主机名，创建通行密钥，添加连接，并在设备上导入链接。" },
    ],
  },
  preview: { title: "晚上好", subtitle: "一切运行正常。", status: "系统健康", connections: "连接", routes: "路由", traffic: "本月流量", online: "在线", healthy: "所有服务正常", primary: "Hysteria 2 · 主线路", fallback: "VLESS · 备用线路" },
  control: {
    eyebrow: "掌控，而非繁琐管理",
    title: "需要时，技术细节始终可见",
    text: "Outpost 让日常操作保持简单，同时为所有者保留真正的运维控制。",
    points: ["通行密钥登录、管理员邀请与分权限 API 令牌", "路由规则草稿、发布、回滚与共享路由订阅", "服务健康监控、内置网络诊断与事件历史", "签名更新、独立引擎升级与加密备份恢复"],
  },
  privacy: {
    eyebrow: "明确的隐私边界",
    title: "准确说明比不可能的承诺更重要",
    text: "Outpost 减少对 VPN 公司的依赖，但并不会让您隐形。您仍需选择并信任自己的 VPS 服务商。",
    points: [
      { icon: "check", title: "不保存浏览历史", text: "目标域名、URL、凭据、令牌和订阅密钥不会写入事件日志。" },
      { icon: "shield", title: "安装前验证发布版本", text: "安装引导脚本会在启用前验证独立 Minisign 签名与每个文件的校验和。" },
      { icon: "info", title: "不保证绕过所有限制", text: "网络过滤不断变化，有时仍需要更换服务商、IP 地址或网络路径。" },
    ],
    link: "阅读隐私与限制",
  },
  setup: {
    eyebrow: "安装 Outpost",
    title: "从全新的 Ubuntu 服务器开始",
    text: "安装程序会下载最新签名版本、配置防火墙和服务，然后通过固定的 https://SERVER_IP/ 地址提供初始设置。",
    needs: ["Ubuntu 24.04 amd64", "公网 IPv4 地址", "TCP 80 与 443 空闲且开放", "UDP 443 空闲且开放"],
    action: "安装指南",
    warning: "请使用可随时重装的独立服务器，并将加密备份保存在 VPS 之外。",
  },
  faq: {
    eyebrow: "常见问题",
    title: "先说明最重要的事情",
    items: [
      { question: "Outpost 是一家 VPN 服务吗？", answer: "不是。Outpost 是安装在您自己 VPS 上的软件，不提供共享服务器网络，也没有按月 VPN 订阅。" },
      { question: "需要理解 Hysteria、Xray 或其他引擎吗？", answer: "正常安装无需了解。Outpost 会默认配置内置的 Hysteria 2 与 Xray（VLESS XHTTP / gRPC）并生成可直接使用的客户端订阅；如有需要，也可在面板中按需安装 Mihomo、sing-box 与 AmneziaWG 3.1。" },
      { question: "哪些设备可以连接？", answer: "Outpost 生成兼容 Mihomo、sing-box 与 Xray 的配置，并提供 URI 链接以及可选引擎的 NaiveProxy JSON 和 AmneziaWG .conf，可用于 macOS、Windows、Linux、Android 和 iOS 应用。" },
      { question: "必须拥有域名吗？", answer: "设置过程中可以选择免费主机名，也可以使用已有域名。" },
      { question: "Outpost 能让我匿名吗？", answer: "不能。它保护设备与服务器之间的流量，并让您掌控 VPN 端点。VPS 服务商和目标网站仍可能看到与其相关的元数据。" },
    ],
  },
  footer: { text: "为您在意的人和设备提供私人连接。", product: "产品", resources: "资源", legal: "法律信息", license: "AGPL-3.0-only", privacy: "隐私与限制" },
  docs: {
    how: { eyebrow: "文档", title: "Outpost VPN 的工作方式", description: "用于管理内置 Hysteria 2、Xray 以及可选 Mihomo、sing-box 和 AmneziaWG 3.1 引擎的网页控制面板，将连接、路由、流量、网络诊断、配置和服务器运维集中到一个地方。", sections: [
      { title: "控制面板，而不是新协议", text: ["Outpost 使用成熟的代理引擎提供 VPN 传输：默认内置 Hysteria 2（UDP/443）与 Xray（TCP/443 上的 VLESS XHTTP 和 VLESS gRPC），并可按需安装可选的 Mihomo（AnyTLS、TrustTunnel，以及实验性的 Sudoku 和 Mieru）、sing-box（Naive）与 AmneziaWG 3.1（UDP/51820）。它负责安装引擎、同步凭据、连接方式与服务，并将原本分散的配置文件整合为一个清晰的系统。"] },
      { title: "在浏览器中完整配置引擎", text: ["向导设置覆盖日常操作，且引擎安装与连接方式分开管理。需要更深入控制时，管理员还可以编辑已安装引擎（Hysteria 2、Xray、Mihomo、sing-box、AmneziaWG）的配置模板、预览变更、执行验证并应用修改；服务未正常启动时会自动回滚。"] },
      { title: "管理连接与订阅", text: ["通过网页界面创建、暂停、轮换和归档连接。每个连接都有一条稳定的订阅链接，Outpost 会按所选客户端配置生成 Mihomo（含 modern）、sing-box（含 modern）、Xray JSON 或 URI 链接，且仅包含该配置支持的方式；此外也提供独立的 NaiveProxy JSON 与 AmneziaWG .conf 导出。"] },
      { title: "在一个地方发布路由", text: ["本地路由修改经过草稿、检查、发布与回滚，支持 GeoSite 与 GeoIP 规则集，也可订阅共享的 HTTPS 路由源并与本地覆盖规则合并。支持完整路由的客户端通过同一链接获取当前规则（若客户端未开启自动更新，手动刷新即可应用），无需在每台设备上重复设置。"] },
      { title: "查看流量、健康状态与诊断，而非浏览记录", text: ["Outpost 跨已安装引擎收集每个连接的汇总流量与在线状态，监控服务、端口、CPU/内存/磁盘、TLS 和协议健康，并提供内置网络诊断（DNS、TCP、TLS、HTTP、ICMP 与测速），但不会保存访问目标历史。"] },
      { title: "使用 AI 管理整台服务器", text: ["同一面板还管理签名发布版本、独立引擎安装与升级、加密备份、恢复、域名和安全事件。位于 /api/v1/mcp 的原生 MCP 让 AI 助手可以检查状态、运行诊断并管理连接、方式和路由，而敏感操作仍受令牌权限限制并需要明确确认。"] },
    ] },
    install: { eyebrow: "文档", title: "安装 Outpost", description: "创建 VPS 时自动安装，或连接到已经运行的全新服务器并执行一条命令。", sections: [
      { title: "服务器要求", text: ["使用带公网 IPv4 的全新 Ubuntu 24.04 amd64 VPS。"], bullets: ["建议至少 1 GB 内存与 10 GB 可用磁盘", "TCP 22、80、443 可访问", "UDP 443 可访问", "TCP 与 UDP 的 80/443 端口没有其他 Web 服务或 VPN", "如安装可选引擎，按需开放对应端口（例如 AnyTLS 1443/TCP、TrustTunnel 2443/TCP、Naive 3443/TCP、AmneziaWG 3.1 51820/UDP）"] },
      { title: "方式一：创建 VPS 时安装", text: ["如果服务商支持 Post-install 脚本 URL，请在创建或重装 VPS 时粘贴下方链接。服务器首次启动后，Outpost 会自动安装。"], commands: ["postinstall"], note: "不同服务商使用的字段名称不同，请选择接受启动脚本 URL 的字段。" },
      { title: "方式二：安装到已运行的 VPS", text: ["打开终端，通过 SSH 以 root 身份连接服务器，或使用服务商的网页控制台。将 SERVER_IP 替换为公网 IPv4 地址，然后执行安装命令。"], commands: ["ssh", "install"], note: "安装命令先将脚本保存到文件，由引导脚本验证发布包的 Minisign 签名与校验和后再以 root 身份执行安装。" },
      { title: "在浏览器中继续", text: ["安装结束后，在浏览器中打开 https://SERVER_IP/。选择免费主机名或自己的域名，等待 DNS 与最终证书完成，然后在永久域名上创建所有者通行密钥（passkey）。"], note: "IP 地址是固定的初始设置入口，并非一次性安装链接。" },
    ] },
    connect: { eyebrow: "文档", title: "创建第一个连接", description: "为连接命名，然后在每台设备上导入同一条现成链接。", sections: [
      { title: "创建", text: ["打开“连接”，选择“新建连接”，并使用容易识别的名称。Outpost 会生成一组凭据和通用订阅链接。"] },
      { title: "选择应用", text: ["连接页面会根据当前平台推荐兼容应用（Mihomo、sing-box 与 Xray 客户端），并在支持时提供复制、二维码与深链接；高级导出还提供 modern 配置、URI 链接、NaiveProxy JSON 与 AmneziaWG .conf。"] },
      { title: "导入并验证", text: ["导入链接，启用配置，然后访问需要经过代理的网站。流量到达服务器后，连接会显示在线。"], note: "任何获得链接的人都可以使用此连接。链接泄露后请立即轮换。" },
    ] },
    routing: { eyebrow: "文档", title: "路由", description: "集中选择直连、代理或阻止——支持本地版本修订与可选的共享路由订阅。", sections: [
      { title: "三种动作", text: ["DIRECT 使用设备原有网络，PROXY 通过 Outpost，BLOCK 拒绝流量。规则自上而下按域名、后缀、IP/CIDR 网段、GeoSite 与 GeoIP 分类匹配。"], bullets: ["本地网络保持直连", "需要服务器的目标使用代理", "阻止不需要的协议或目标"] },
      { title: "草稿、发布与回滚", text: ["本地修改会保留在草稿中，直到您检查并发布带版本号的修订；之前的修订可随时回滚。支持路由的客户端通过订阅获取已发布规则（若未开启自动更新，发布后需手动刷新订阅）；独立的 NaiveProxy JSON 与 AmneziaWG .conf 导出不包含 Outpost 路由。"], note: "请保留覆盖范围足够广的最后一条规则，避免意外断网。" },
      { title: "共享路由订阅", text: ["如果您管理多台服务器，可以订阅带版本号的 HTTPS 路由源（例如 Outpost Rules Server），支持可选的 Bearer 令牌与轮询间隔。拉取的规则经校验后与本地规则合并，且本地规则始终优先。"] },
    ] },
    operations: { eyebrow: "文档", title: "运维与恢复", description: "了解健康状态、控制更新，并保留可迁移的备份。", sections: [
      { title: "健康状态与诊断", text: ["“首页”、“协议”与“引擎”页面显示服务器资源、TLS、GeoIP/GeoSite 规则集、Outpost 与 Nginx 服务及所有已安装引擎（Hysteria 2、Xray、Mihomo、sing-box、AmneziaWG 3.1）的运行状态。受限的网络诊断通过 HTTP API 或 MCP（diagnostic_run）启动；客户端侧执行则使用 outpostctl diagnose --operation <UUID> --interface <if>。"] },
      { title: "更新", text: ["Outpost 下载经 Minisign 验证的不可变发布版本，并保留上一版本在更新失败时自动回滚。各个代理引擎也可以通过 SHA-256 校验独立检查、安装和升级。"] },
      { title: "备份", text: ["首次设置和重要变更后创建使用 age 加密的备份，并把文件保存在 VPS 之外。备份有意不包含代理引擎二进制文件。"], bullets: ["SQLite 数据库、主密钥与可变设置", "环境配置、Nginx 配置和所有已安装引擎的私有配置", "所有者访问与已发布路由"] },
    ] },
    security: { eyebrow: "文档", title: "安全模型", description: "Outpost 保护、记录以及刻意不做的事情。", sections: [
      { title: "所有者访问", text: ["控制面板使用 WebAuthn 通行密钥，并可通过单次、24 小时有效的邀请为受信任管理员注册独立通行密钥（撤销通行密钥也会同时终止其会话）。自动化与 MCP 可以使用权限受限且可独立撤销的 API 令牌。"] },
      { title: "服务器边界", text: ["Outpost 以非 root 用户运行在 Nginx 后方。受白名单限制的轻量级 root 代理（outpost-agent）仅通过本地 Unix socket 执行固定维护操作。"] },
      { title: "日志与流量", text: ["系统保留运维事件和连接的汇总流量，不记录浏览目标、原始凭据、订阅令牌和秘密传输路径。"] },
    ] },
    troubleshooting: { eyebrow: "文档", title: "故障排除", description: "按有效顺序检查常见安装与连接问题。", sections: [
      { title: "安装程序未显示设置链接", text: ["确认系统为 Ubuntu 24.04 amd64，TCP 与 UDP 的 80/443 端口未被占用，DNS 正常，并可访问外部 HTTPS。"] },
      { title: "域名配置无法完成", text: ["确认 A 记录直接指向服务器 IPv4，等待 DNS 传播，并在设置期间关闭隐藏源站的代理或 CDN。"] },
      { title: "设备无法连接", text: ["刷新订阅，确认客户端支持已启用的协议（部分传输方式需要 Mihomo/sing-box 的 modern 配置或独立的 NaiveProxy/AmneziaWG 导出），分别测试 Wi-Fi 和移动网络，再查看“引擎”、“协议”和“日志”中的具体错误；也可通过 HTTP API 或 MCP（diagnostic_run）启动受限的网络诊断，并在客户端使用 outpostctl diagnose --operation <UUID> --interface <if> 执行检测。"], note: "某些网络会封锁整个托管 IP 段，仅在同一 IP 上更换协议可能无效。" },
    ] },
    privacy: { eyebrow: "法律信息", title: "隐私与限制", description: "本网站和 Outpost 收集什么，以及自托管无法承诺什么。", sections: [
      { title: "本网站", text: ["outpostvpn.xyz 不提供账户、表单、分析、广告、第三方字体或追踪脚本。Cloudflare 为提供静态文件会处理必要的网络请求。"] },
      { title: "您的 Outpost 服务器", text: ["Outpost 保存运行状态、连接凭据、汇总流量和安全事件，不保存浏览历史或目标日志。"] },
      { title: "限制", text: ["Outpost 不是匿名网络，也无法保证通过所有过滤系统。VPS 服务商、网络运营商和目标服务可能观察到其连接部分的相关元数据。"] },
    ] },
  },
  notfound: { title: "地图上没有这个前哨", text: "页面可能已移动，或地址不完整。", action: "返回首页" },
};

export default copy;
