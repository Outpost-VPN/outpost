import type { Copy } from "../content";

const copy: Copy = {
  meta: {
    title: "Outpost VPN — 部署在您自己服务器上的 VPN",
    description: "在自己的服务器上运行私密、稳定的 VPN。将 Outpost 安装到全新的 Ubuntu VPS，并连接您的设备、家人与朋友。",
  },
  nav: { features: "为什么选择 Outpost", works: "工作方式", docs: "文档", install: "安装", github: "GitHub", menu: "菜单" },
  common: { beta: "公开测试版", read: "阅读文档", copy: "复制", copied: "已复制", requirements: "所需条件", language: "语言", home: "首页" },
  hero: {
    eyebrow: "人人都能理解的自托管 VPN",
    title: "您的 VPN。",
    accent: "您的服务器。",
    text: "Outpost 把一台全新的 VPS 变成手机、电脑、家人与朋友都能使用的私人连接，并提供引导式设置和清晰的控制面板。",
    primary: "安装 Outpost",
    secondary: "了解工作方式",
    note: "免费开源。您只需支付 VPS 和可选域名的费用。",
  },
  proof: ["一条命令完成安装", "两种独立传输方式", "不记录浏览历史", "签名发布版本"],
  benefits: {
    eyebrow: "为什么选择 Outpost",
    title: "拥有自己的基础设施，不必承受复杂配置",
    text: "服务器始终由您掌控，繁琐的技术工作交给 Outpost。",
    items: [
      { icon: "server", title: "您自己的服务器", text: "不与陌生人共享商业 VPN 账户。连接运行在由您选择和管理的 VPS 上。" },
      { icon: "signal", title: "面向复杂网络", text: "UDP 上的 Hysteria 2 与 TCP 上的 VLESS 提供相互独立的备用路径。" },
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
      { title: "准备一台全新 VPS", text: "需要 Ubuntu 24.04 amd64、公共 IPv4，以及开放的 80 和 443 端口。" },
      { title: "运行一条命令", text: "在服务商网页控制台中粘贴签名安装程序。Outpost 会验证并配置发布版本。" },
      { title: "在浏览器中完成", text: "选择主机名，创建通行密钥，添加连接，并在设备上导入链接。" },
    ],
  },
  preview: { title: "晚上好", subtitle: "一切运行正常。", status: "系统健康", connections: "连接", routes: "路由", traffic: "本月流量", online: "在线", healthy: "所有服务正常", primary: "Hysteria 2 · 主线路", fallback: "VLESS · 备用线路" },
  control: {
    eyebrow: "掌控，而非繁琐管理",
    title: "需要时，技术细节始终可见",
    text: "Outpost 让日常操作保持简单，同时为所有者保留真正的运维控制。",
    points: ["通行密钥登录与分权限 API 令牌", "路由规则草稿、检查、发布和回滚", "服务健康状态与清晰的事件历史", "签名更新、加密备份和恢复"],
  },
  privacy: {
    eyebrow: "明确的隐私边界",
    title: "准确说明比不可能的承诺更重要",
    text: "Outpost 减少对 VPN 公司的依赖，但并不会让您隐形。您仍需选择并信任自己的 VPS 服务商。",
    points: [
      { icon: "check", title: "不保存浏览历史", text: "目标域名、URL、凭据、令牌和订阅密钥不会写入事件日志。" },
      { icon: "shield", title: "安装前验证发布版本", text: "Bootstrap 会在启用前验证独立 Minisign 签名与每个文件的校验和。" },
      { icon: "info", title: "不保证绕过所有限制", text: "网络过滤不断变化，有时仍需要更换服务商、IP 地址或网络路径。" },
    ],
    link: "阅读隐私与限制",
  },
  setup: {
    eyebrow: "安装测试版",
    title: "从全新的 Ubuntu 服务器开始",
    text: "安装程序会下载最新签名版本、配置防火墙和服务，然后通过固定的 https://SERVER_IP/ 地址提供初始设置。",
    needs: ["Ubuntu 24.04 amd64", "公共 IPv4 地址", "TCP 80 与 443 可用", "UDP 443 可用"],
    action: "安装指南",
    warning: "Outpost 仍处于公开测试阶段。请使用可以重装的服务器，并保留独立的恢复方式。",
  },
  faq: {
    eyebrow: "常见问题",
    title: "先说明最重要的事情",
    items: [
      { question: "Outpost 是一家 VPN 服务吗？", answer: "不是。Outpost 是安装在您自己 VPS 上的软件，不提供共享服务器网络，也没有按月 VPN 订阅。" },
      { question: "需要理解 Hysteria 或 Xray 吗？", answer: "正常安装无需了解。Outpost 会配置两种传输方式并生成可直接使用的客户端订阅。" },
      { question: "哪些设备可以连接？", answer: "Outpost 生成兼容 Mihomo、sing-box 与 Xray 的配置，可用于 macOS、Windows、Linux、Android 和 iOS 应用。" },
      { question: "必须拥有域名吗？", answer: "设置过程中可以选择免费主机名，也可以使用已有域名。" },
      { question: "Outpost 能让我匿名吗？", answer: "不能。它保护设备与服务器之间的流量，并让您掌控 VPN 端点。VPS 服务商和目标网站仍可能看到与其相关的元数据。" },
    ],
  },
  footer: { text: "为您在意的人和设备提供私人连接。", product: "产品", resources: "资源", legal: "法律信息", license: "AGPL-3.0-only", privacy: "隐私与限制" },
  docs: {
    how: { eyebrow: "文档", title: "Outpost VPN 的工作方式", description: "用于管理 Xray 和 Hysteria 2 的网页控制面板，将连接、路由、流量、配置和服务器运维集中到一个地方。", sections: [
      { title: "控制面板，而不是新协议", text: ["Outpost 使用成熟的 Xray 和 Hysteria 2 引擎提供 VPN 传输。它负责安装引擎、同步凭据和服务，并将原本分散的配置文件整合为一个易于理解的系统。"] },
      { title: "在浏览器中完整配置引擎", text: ["向导设置覆盖日常操作。需要更深入控制时，所有者还可以编辑完整的 Xray 与 Hysteria 配置模板、预览生成文件、执行验证并应用修改；服务异常时会自动恢复。"] },
      { title: "管理连接与订阅", text: ["通过网页界面创建、轮换和归档连接。每个连接都有一条稳定的订阅链接，兼容应用可将其转换为 Hysteria、Xray、Mihomo 或 sing-box 配置。"] },
      { title: "在一个地方发布路由", text: ["路由修改经过草稿、检查和发布。订阅设备通过同一链接获得当前规则，因此新增被封锁网站或服务器端修改无需在每台手机和电脑上重复设置。"] },
      { title: "查看流量和健康状态，而非浏览记录", text: ["Outpost 收集每个连接的汇总流量与在线状态，并监控服务、端口、磁盘、TLS 和协议健康。它会显示运行情况和需要处理的问题，但不会保存访问目标历史。"] },
      { title: "使用 AI 管理整台服务器", text: ["同一面板还管理签名更新、加密备份、恢复、域名和安全事件。原生 MCP 让 AI 助手可以检查状态并准备更改，而敏感操作仍受权限限制并需要明确确认。"] },
    ] },
    install: { eyebrow: "文档", title: "安装 Outpost", description: "创建 VPS 时自动安装，或连接到已经运行的全新服务器并执行一条命令。", sections: [
      { title: "服务器要求", text: ["使用带公共 IPv4 的全新 Ubuntu 24.04 amd64 VPS。"], bullets: ["至少 1 GB 内存与 10 GB 可用磁盘", "TCP 22、80、443 可访问", "UDP 443 可访问", "80/443 端口没有其他 Web 服务或 VPN"] },
      { title: "方式一：创建 VPS 时安装", text: ["如果服务商支持 Post-install 脚本 URL，请在创建或重装 VPS 时粘贴下方链接。服务器首次启动后，Outpost 会自动安装。"], commands: ["postinstall"], note: "不同服务商使用的字段名称不同，请选择接受启动脚本 URL 的字段。" },
      { title: "方式二：安装到已运行的 VPS", text: ["打开终端，通过 SSH 以 root 身份连接服务器，或使用服务商的网页控制台。将 SERVER_IP 替换为公共地址，然后执行安装命令。"], commands: ["ssh", "install"], note: "安装程序先把脚本保存到文件并验证签名发布版本，然后才以 root 身份安装。" },
      { title: "在浏览器中继续", text: ["安装结束后，在浏览器中打开 https://SERVER_IP/。选择免费主机名或自己的域名，等待 DNS 与最终证书完成，然后在永久域名上创建所有者 passkey。"], note: "IP 地址是固定的初始设置入口，并非一次性安装链接。" },
    ] },
    connect: { eyebrow: "文档", title: "创建第一个连接", description: "为连接命名，然后在每台设备上导入同一条现成链接。", sections: [
      { title: "创建", text: ["打开“连接”，选择添加连接，并使用容易识别的名称。Outpost 会生成一组凭据和通用订阅链接。"] },
      { title: "选择应用", text: ["连接页面会根据当前平台推荐兼容应用，并在支持时提供复制、二维码与深层链接。"] },
      { title: "导入并验证", text: ["导入链接，启用配置，然后访问需要经过代理的网站。流量到达服务器后，连接会显示在线。"], note: "任何获得链接的人都可以使用此连接。链接泄露后请立即轮换。" },
    ] },
    routing: { eyebrow: "文档", title: "路由", description: "无需修改客户端配置，即可选择直连、代理或阻止。", sections: [
      { title: "三种动作", text: ["DIRECT 使用设备原有网络，PROXY 通过 Outpost，BLOCK 拒绝流量。规则自上而下匹配。"], bullets: ["本地网络保持直连", "需要服务器的目标使用代理", "阻止不需要的协议或目标"] },
      { title: "草稿与发布", text: ["修改会保留在草稿中，直到您检查并发布。客户端通过订阅获取已发布规则。"], note: "请保留覆盖范围足够广的最后一条规则，避免意外断网。" },
    ] },
    operations: { eyebrow: "文档", title: "运维与恢复", description: "了解健康状态、控制更新，并保留可迁移的备份。", sections: [
      { title: "健康状态", text: ["概览与“协议”页面显示服务器资源、TLS、订阅、规则集、Hysteria、Xray 与 Outpost 服务状态。"] },
      { title: "更新", text: ["Outpost 下载签名的不可变发布版本，并保留上一版本，在更新失败时自动回滚。"] },
      { title: "备份", text: ["首次设置和重要变更后创建加密 age 备份，并把文件保存在 VPS 之外。"], bullets: ["数据库与可变设置", "凭据和私有引擎配置", "所有者访问与已发布路由"] },
    ] },
    security: { eyebrow: "文档", title: "安全模型", description: "Outpost 保护、记录以及刻意不做的事情。", sections: [
      { title: "所有者访问", text: ["控制面板使用 WebAuthn 通行密钥。自动化可以使用权限受限且可独立撤销的 API 令牌。"] },
      { title: "服务器边界", text: ["Outpost 以非 root 用户运行在 Nginx 后方。一个小型白名单 root agent 只通过本地 Unix socket 执行固定维护操作。"] },
      { title: "日志与流量", text: ["系统保留运维事件和连接的汇总流量，不记录浏览目标、原始凭据、订阅令牌和秘密传输路径。"] },
    ] },
    troubleshooting: { eyebrow: "文档", title: "故障排除", description: "按有效顺序检查常见安装与连接问题。", sections: [
      { title: "安装程序未显示设置链接", text: ["确认系统为 Ubuntu 24.04 amd64，80/443 未被占用，DNS 正常，并可访问外部 HTTPS。"] },
      { title: "域名无法完成", text: ["确认 A 记录直接指向服务器 IPv4，等待 DNS 传播，并在设置期间关闭隐藏源站的代理或 CDN。"] },
      { title: "设备无法连接", text: ["刷新订阅，使用推荐应用，分别测试 Wi-Fi 和移动网络，再查看“协议”和“日志”中的具体错误。"], note: "某些网络会封锁整个托管 IP 段，仅在同一 IP 上更换协议可能无效。" },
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
