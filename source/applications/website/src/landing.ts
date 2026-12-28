import type { LocaleId } from "./config.ts";

export interface LandingStep {
  title: string;
  text: string;
}

export interface LandingPoint {
  title: string;
  text: string;
}

export interface LandingCopy {
  nav: { why: string; works: string; apps: string; compare: string };
  hero: {
    eyebrow: string;
    title: string;
    text: string;
    primary: string;
    secondary: string;
    proof: string[];
    restricted: string;
    open: string;
  };
  install: {
    eyebrow: string;
    title: string;
    text: string;
    steps: LandingStep[];
    requirement: string;
  };
  panel: {
    eyebrow: string;
    title: string;
    text: string;
    points: string[];
    imageAlt: string;
  };
  sync: {
    eyebrow: string;
    title: string;
    text: string;
    accent: string;
    accentText: string;
  };
  blocking: {
    eyebrow: string;
    title: string;
    text: string;
  };
  ai: {
    eyebrow: string;
    title: string;
    text: string;
    capabilities: string[];
    labels: { assistant: string; connections: string; routes: string; health: string };
    question: string;
    answer: string;
  };
  clients: {
    eyebrow: string;
    title: string;
    text: string;
    platforms: string[];
  };
  compare: {
    eyebrow: string;
    title: string;
    products: LandingPoint[];
    question: string;
    answer: string;
  };
  trust: {
    eyebrow: string;
    title: string;
    points: LandingPoint[];
  };
}

export const landing: Record<LocaleId, LandingCopy> = {
  en: {
    nav: { why: "Why Outpost", works: "How it works", apps: "Apps", compare: "Compare" },
    hero: {
      eyebrow: "Self-hosted VPN, made simple",
      title: "Your server. Your rules.",
      text: "A private VPN on your own VPS — simple to install, simple to share, and simple to keep working.",
      primary: "Install Outpost",
      secondary: "What is it?",
      proof: ["No Linux knowledge", "AI-ready", "Everything in one place"],
      restricted: "Restricted network",
      open: "Open internet",
    },
    install: {
      eyebrow: "From VPS to VPN — without a terminal",
      title: "Set up your own VPN in the browser.",
      text: "Paste this link into your provider's Post-install script URL field when you create the VPS. Outpost will be ready when the server starts.",
      steps: [
        { title: "Create the VPS", text: "Create a fresh VPS in your provider panel and paste the Post-install link before launch." },
        { title: "Outpost installs", text: "Outpost installs automatically, prepares a temporary HTTPS certificate, and becomes available at your server's IP address as soon as the VPS starts." },
        { title: "Continue in the browser", text: "Open that address in any browser and connect your domain for a permanent HTTPS certificate. Then manage connections, routing, profiles, updates, and the rest of your VPN there." },
      ],
      requirement: "Requires a clean Ubuntu 24.04 amd64 VPS",
    },
    panel: {
      eyebrow: "Everything in one place",
      title: "One clear web panel. Your whole VPN.",
      text: "See server health and traffic, create connections, publish routes, configure Hysteria 2, Xray, Mihomo, sing-box, and AmneziaWG 3.1, run diagnostics, and install updates — all from the browser.",
      points: ["Connections and traffic", "Routes and protocols", "Updates and maintenance"],
      imageAlt: "Outpost web panel showing server health, traffic, and connections",
    },
    sync: {
      eyebrow: "Split tunneling, managed centrally",
      title: "Only the traffic that needs Outpost goes through Outpost.",
      text: "Blocked and selected destinations travel through your server. Local services and anything you choose can connect directly, keeping local speed and location.",
      accent: "Change the rules in one place.",
      accentText: "Outpost publishes the routing policy centrally. Compatible clients download updates automatically through the same subscription link — no manual changes on every device.",
    },
    blocking: {
      eyebrow: "Built for heavy blocking",
      title: "Multiple ways through.",
      text: "Outpost starts with Hysteria 2 (UDP) and Xray (VLESS XHTTP/gRPC over TCP), and lets you add Mihomo, sing-box, and AmneziaWG 3.1 directly from the panel. Set their priority centrally and add transports without replacing every client link.",
    },
    ai: {
      eyebrow: "Native AI support through MCP",
      title: "Use the panel. Or just ask your AI.",
      text: "Ask an AI assistant with server access to install Outpost. Then use native MCP to create connections, update routes, and check the server — no panel required.",
      capabilities: ["Install with AI", "Manage through MCP", "Confirm sensitive changes"],
      labels: { assistant: "AI assistant", connections: "Connections", routes: "Routes", health: "Server health" },
      question: "What does native AI support mean?",
      answer: "Outpost exposes its own MCP interface with scoped tokens and explicit confirmation for sensitive actions. Your assistant works with Outpost directly instead of imitating clicks in the web panel.",
    },
    clients: {
      eyebrow: "One link. Every major platform.",
      title: "Open internet. Any device.",
      text: "Outpost works with a growing range of compatible VPN clients across iOS, macOS, Android, Windows, and Linux. Pick the app you prefer and add the connection with a link or QR code.",
      platforms: ["iOS", "macOS", "Android", "Windows", "Linux"],
    },
    compare: {
      eyebrow: "Different tools for different jobs",
      title: "Choose the panel that fits the job.",
      products: [
        { title: "Outpost", text: "A personal or family VPN, managed in the browser." },
        { title: "3x-ui", text: "A flexible multi-protocol panel for advanced users." },
        { title: "Marzban", text: "A multi-user proxy platform for larger deployments." },
      ],
      question: "How is Outpost different from 3x-ui and Marzban?",
      answer: "3x-ui is a broad multi-protocol panel for advanced administrators, while Marzban is a multi-user proxy platform. Outpost is deliberately focused on a personal or family VPN: guided browser workflows, central routing, ready client links, and native AI management through MCP.",
    },
    trust: {
      eyebrow: "Your server. Your control.",
      title: "Private by design. Controlled by you.",
      points: [
        { title: "Open source", text: "Transparent and auditable." },
        { title: "Your VPS", text: "You own the server and control the data." },
        { title: "No traffic inspection", text: "Outpost does not inspect your traffic." },
        { title: "AI-ready", text: "Install and manage Outpost through native MCP." },
      ],
    },
  },
  ru: {
    nav: { why: "Почему Outpost", works: "Как это работает", apps: "Приложения", compare: "Сравнение" },
    hero: {
      eyebrow: "Свой VPN — без лишней сложности",
      title: "Ваш сервер. Ваши правила.",
      text: "Приватный VPN на вашем VPS — легко установить, поделиться и поддерживать в рабочем состоянии.",
      primary: "Установить Outpost",
      secondary: "Что это?",
      proof: ["Без знаний Linux", "Готов к работе с AI", "Всё в одной панели"],
      restricted: "Интернет с ограничениями",
      open: "Открытый интернет",
    },
    install: {
      eyebrow: "Из VPS в VPN — без терминала",
      title: "Настройте свой VPN в браузере.",
      text: "При создании VPS вставьте эту ссылку в поле URL Post-install-скрипта у вашего провайдера. После запуска сервера Outpost уже готов.",
      steps: [
        { title: "Создайте VPS", text: "Создайте чистый VPS в панели провайдера и перед запуском вставьте Post-install ссылку." },
        { title: "Outpost установится", text: "Outpost установится автоматически, подготовит временный HTTPS-сертификат и станет доступен по IP-адресу сервера сразу после запуска VPS." },
        { title: "Продолжите в браузере", text: "Откройте этот адрес в любом браузере и подключите домен для постоянного HTTPS-сертификата. Там же управляйте подключениями, маршрутами, профилями, обновлениями и остальными настройками VPN." },
      ],
      requirement: "Нужен чистый VPS с Ubuntu 24.04 amd64",
    },
    panel: {
      eyebrow: "Всё управление — в браузере",
      title: "Одна понятная веб-панель. Весь ваш VPN.",
      text: "Следите за сервером и трафиком, создавайте подключения, публикуйте маршруты, настраивайте Hysteria 2, Xray, Mihomo, sing-box и AmneziaWG 3.1, запускайте диагностику и устанавливайте обновления — всё в браузере.",
      points: ["Подключения и трафик", "Маршруты и протоколы", "Обновления и обслуживание"],
      imageAlt: "Веб-панель Outpost с состоянием сервера, трафиком и подключениями",
    },
    sync: {
      eyebrow: "Раздельное туннелирование с единым управлением",
      title: "Через Outpost идёт только тот трафик, которому это нужно.",
      text: "Заблокированные и выбранные сайты открываются через ваш сервер. Локальные сервисы и всё, что вы укажете, могут подключаться напрямую — с местной скоростью и геолокацией.",
      accent: "Изменяйте правила в одном месте.",
      accentText: "Outpost публикует политику маршрутизации централизованно. Совместимые клиенты автоматически получают обновления по той же ссылке подписки — без ручной настройки каждого устройства.",
    },
    blocking: {
      eyebrow: "Для сетей с жёсткой фильтрацией",
      title: "Несколько путей сквозь блокировки.",
      text: "Сразу работают Hysteria 2 (UDP) и Xray (VLESS XHTTP/gRPC по TCP), а прямо из панели можно добавить Mihomo, sing-box и AmneziaWG 3.1. Их приоритет настраивается централизованно, без замены ссылок у всех клиентов.",
    },
    ai: {
      eyebrow: "Нативная поддержка AI через MCP",
      title: "Откройте панель. Или просто попросите AI.",
      text: "Попросите AI-ассистента с доступом к серверу установить Outpost. Затем через native MCP создавайте подключения, обновляйте маршруты и проверяйте сервер — панель открывать необязательно.",
      capabilities: ["Установить с помощью AI", "Управлять через MCP", "Подтверждать важные действия"],
      labels: { assistant: "AI-ассистент", connections: "Подключения", routes: "Маршруты", health: "Состояние сервера" },
      question: "Что значит нативная поддержка AI?",
      answer: "Outpost предоставляет собственный MCP-интерфейс с ограниченными токенами и явным подтверждением важных действий. Ассистент работает с Outpost напрямую, а не имитирует клики в веб-панели.",
    },
    clients: {
      eyebrow: "Одна ссылка. Все основные платформы.",
      title: "Открытый интернет. Любое устройство.",
      text: "Outpost работает с растущим набором совместимых VPN-клиентов для iOS, macOS, Android, Windows и Linux. Выберите удобное приложение и добавьте подключение по ссылке или QR-коду.",
      platforms: ["iOS", "macOS", "Android", "Windows", "Linux"],
    },
    compare: {
      eyebrow: "Разные инструменты для разных задач",
      title: "Выберите панель под свою задачу.",
      products: [
        { title: "Outpost", text: "Личный или семейный VPN с управлением в браузере." },
        { title: "3x-ui", text: "Гибкая мультипротокольная панель для опытных пользователей." },
        { title: "Marzban", text: "Многопользовательская прокси-платформа для крупных установок." },
      ],
      question: "Чем Outpost отличается от 3x-ui и Marzban?",
      answer: "3x-ui — универсальная мультипротокольная панель для опытных администраторов, а Marzban — многопользовательская прокси-платформа. Outpost намеренно сфокусирован на личном или семейном VPN: понятное управление в браузере, централизованные маршруты, готовые ссылки для клиентов и нативное управление через AI по MCP.",
    },
    trust: {
      eyebrow: "Ваш сервер. Ваш контроль.",
      title: "Приватность по архитектуре. Контроль — у вас.",
      points: [
        { title: "Открытый код", text: "Прозрачно и проверяемо." },
        { title: "Ваш VPS", text: "Сервер и данные под вашим контролем." },
        { title: "Без анализа трафика", text: "Outpost не просматривает ваш трафик." },
        { title: "Готов к работе с AI", text: "Устанавливайте и управляйте Outpost через нативный MCP." },
      ],
    },
  },
  zh: {
    nav: { why: "为何选择 Outpost", works: "工作方式", apps: "客户端", compare: "对比" },
    hero: {
      eyebrow: "简单易用的自托管 VPN",
      title: "你的服务器。你的规则。",
      text: "在自己的 VPS 上运行私有 VPN：安装简单、分享简单、维护也简单。",
      primary: "安装 Outpost",
      secondary: "什么是 Outpost？",
      proof: ["无需 Linux 知识", "原生 AI 支持", "一切集中管理"],
      restricted: "受限网络",
      open: "开放互联网",
    },
    install: {
      eyebrow: "从 VPS 到 VPN，无需终端",
      title: "在浏览器中设置你自己的 VPN。",
      text: "创建 VPS 时，将此链接粘贴到服务商的 Post-install 脚本 URL 字段。服务器启动后，Outpost 即可使用。",
      steps: [
        { title: "创建 VPS", text: "在服务商面板中创建全新 VPS，并在启动前粘贴 Post-install 链接。" },
        { title: "Outpost 自动安装", text: "Outpost 会自动安装并准备临时 HTTPS 证书。VPS 启动后，即可通过服务器的 IP 地址访问。" },
        { title: "在浏览器中继续", text: "用任意浏览器打开该地址，并绑定域名以获得长期 HTTPS 证书。随后即可管理连接、路由、配置、更新以及其他 VPN 设置。" },
      ],
      requirement: "需要一台全新的 Ubuntu 24.04 amd64 VPS",
    },
    panel: {
      eyebrow: "所有管理均在浏览器中",
      title: "一个清晰的 Web 面板。管理整个 VPN。",
      text: "查看服务器状态和流量、创建连接、发布路由、配置 Hysteria 2、Xray、Mihomo、sing-box 与 AmneziaWG 3.1、运行网络诊断并安装更新——全部都在浏览器中完成。",
      points: ["连接与流量", "路由与协议", "更新与维护"],
      imageAlt: "显示服务器状态、流量和连接的 Outpost Web 面板",
    },
    sync: {
      eyebrow: "集中管理的分流",
      title: "只有需要 Outpost 的流量才经过 Outpost。",
      text: "被封锁和你选定的目标通过服务器访问。本地服务和你指定的其他流量可以直接连接，保留本地速度和位置。",
      accent: "在一个地方修改规则。",
      accentText: "Outpost 集中发布路由策略。兼容客户端会通过同一订阅链接自动下载更新，无需逐台修改设备。",
    },
    blocking: {
      eyebrow: "为严格封锁而设计",
      title: "多条加密通路。",
      text: "Outpost 默认内置 Hysteria 2（UDP）和 Xray（TCP 上的 VLESS XHTTP/gRPC），并可直接在面板中按需添加 Mihomo、sing-box 与 AmneziaWG 3.1。集中调整优先级，新增传输方式也无需更换每台设备的链接。",
    },
    ai: {
      eyebrow: "通过 MCP 原生支持 AI",
      title: "使用控制面板，或直接询问你的 AI。",
      text: "让具有服务器访问权限的 AI 助手安装 Outpost。随后通过原生 MCP 创建连接、更新路由并检查服务器，无需打开控制面板。",
      capabilities: ["通过 AI 安装", "通过 MCP 管理", "确认敏感操作"],
      labels: { assistant: "AI 助手", connections: "连接", routes: "路由", health: "服务器状态" },
      question: "原生 AI 支持是什么意思？",
      answer: "Outpost 提供自己的 MCP 接口、范围受限的令牌，并对敏感操作要求明确确认。助手直接与 Outpost 交互，而不是模拟点击网页控制面板。",
    },
    clients: {
      eyebrow: "一个链接，覆盖所有主流平台",
      title: "开放互联网。任何设备。",
      text: "Outpost 支持越来越多兼容的 VPN 客户端，覆盖 iOS、macOS、Android、Windows 和 Linux。选择你喜欢的应用，通过链接或二维码添加连接即可。",
      platforms: ["iOS", "macOS", "Android", "Windows", "Linux"],
    },
    compare: {
      eyebrow: "不同工具适合不同任务",
      title: "选择适合你任务的面板。",
      products: [
        { title: "Outpost", text: "面向个人或家庭、可在浏览器中管理的 VPN。" },
        { title: "3x-ui", text: "面向高级用户的灵活多协议面板。" },
        { title: "Marzban", text: "面向较大部署的多用户代理平台。" },
      ],
      question: "Outpost 与 3x-ui、Marzban 有什么不同？",
      answer: "3x-ui 是面向高级管理员的通用多协议面板，Marzban 是多用户代理平台。Outpost 则专注于个人或家庭 VPN：浏览器引导式操作、集中路由、即用型客户端链接，以及通过 MCP 进行原生 AI 管理。",
    },
    trust: {
      eyebrow: "你的服务器。你的控制。",
      title: "隐私源于设计。控制权属于你。",
      points: [
        { title: "开源", text: "透明且可审计。" },
        { title: "你的 VPS", text: "服务器和数据由你控制。" },
        { title: "不检查流量", text: "Outpost 不会查看你的流量。" },
        { title: "原生 AI 支持", text: "通过原生 MCP 安装并管理 Outpost。" },
      ],
    },
  },
  fa: {
    nav: { why: "چرا Outpost", works: "نحوهٔ کار", apps: "برنامه‌ها", compare: "مقایسه" },
    hero: {
      eyebrow: "VPN شخصی، ساده و قابل‌فهم",
      title: "سرور شما. قوانین شما.",
      text: "یک VPN خصوصی روی VPS خودتان؛ نصب، اشتراک‌گذاری و نگهداری آن ساده است.",
      primary: "نصب Outpost",
      secondary: "Outpost چیست؟",
      proof: ["بدون نیاز به دانش Linux", "آماده برای AI", "همه‌چیز در یک پنل"],
      restricted: "شبکهٔ محدود",
      open: "اینترنت آزاد",
    },
    install: {
      eyebrow: "از VPS تا VPN، بدون ترمینال",
      title: "VPN خودتان را در مرورگر راه‌اندازی کنید.",
      text: "هنگام ساخت VPS این لینک را در فیلد URL اسکریپت Post-install ارائه‌دهنده وارد کنید. با روشن‌شدن سرور، Outpost آماده است.",
      steps: [
        { title: "VPS را بسازید", text: "در پنل ارائه‌دهنده یک VPS تازه بسازید و پیش از روشن‌کردن، لینک Post-install را وارد کنید." },
        { title: "Outpost نصب می‌شود", text: "Outpost خودکار نصب می‌شود، یک گواهی موقت HTTPS آماده می‌کند و پس از روشن‌شدن VPS از نشانی IP سرور در دسترس قرار می‌گیرد." },
        { title: "در مرورگر ادامه دهید", text: "این نشانی را در هر مرورگری باز و دامنهٔ خود را برای گواهی دائمی HTTPS متصل کنید. سپس اتصال‌ها، مسیرها، پروفایل‌ها، به‌روزرسانی‌ها و دیگر تنظیمات VPN را همان‌جا مدیریت کنید." },
      ],
      requirement: "نیازمند VPS تازه با Ubuntu 24.04 amd64",
    },
    panel: {
      eyebrow: "همهٔ مدیریت در مرورگر",
      title: "یک پنل وب روشن و ساده. کل VPN شما.",
      text: "وضعیت سرور و ترافیک را ببینید، اتصال بسازید، مسیرها را منتشر کنید، موتورهای Hysteria 2، Xray، Mihomo، sing-box و AmneziaWG 3.1 را تنظیم کنید، عیب‌یابی شبکه را اجرا کنید و به‌روزرسانی نصب کنید—همه در مرورگر.",
      points: ["اتصال‌ها و ترافیک", "مسیرها و پروتکل‌ها", "به‌روزرسانی و نگهداری"],
      imageAlt: "پنل وب Outpost با وضعیت سرور، ترافیک و اتصال‌ها",
    },
    sync: {
      eyebrow: "تونل‌زنی تفکیکی با مدیریت مرکزی",
      title: "فقط ترافیکی که به Outpost نیاز دارد از Outpost عبور می‌کند.",
      text: "مقصدهای مسدودشده و انتخابی از سرور شما عبور می‌کنند. سرویس‌های محلی و هرچه تعیین کنید می‌توانند مستقیم متصل شوند و سرعت و موقعیت محلی را حفظ کنند.",
      accent: "قوانین را در یک جا تغییر دهید.",
      accentText: "Outpost سیاست مسیریابی را مرکزی منتشر می‌کند. برنامه‌های سازگار به‌روزرسانی را خودکار از همان لینک اشتراک دریافت می‌کنند؛ بدون تغییر دستی تک‌تک دستگاه‌ها.",
    },
    blocking: {
      eyebrow: "ساخته‌شده برای مسدودسازی شدید",
      title: "چند راه برای عبور.",
      text: "Outpost به‌صورت پیش‌فرض با Hysteria 2 روی UDP و Xray (پروتکل‌های VLESS XHTTP و gRPC روی TCP) کار می‌کند و به شما اجازه می‌دهد Mihomo، sing-box و AmneziaWG 3.1 را مستقیماً از پنل اضافه کنید. اولویتشان را مرکزی تنظیم کنید و مسیرهای تازه را بدون تعویض لینک همهٔ دستگاه‌ها بیفزایید.",
    },
    ai: {
      eyebrow: "پشتیبانی بومی AI از طریق MCP",
      title: "از پنل استفاده کنید، یا فقط از AI خود بخواهید.",
      text: "از دستیار AI دارای دسترسی به سرور بخواهید Outpost را نصب کند. سپس با MCP بومی اتصال بسازید، مسیرها را به‌روز و سرور را بررسی کنید؛ بدون نیاز به بازکردن پنل.",
      capabilities: ["نصب با AI", "مدیریت از طریق MCP", "تأیید تغییرات حساس"],
      labels: { assistant: "دستیار AI", connections: "اتصال‌ها", routes: "مسیرها", health: "وضعیت سرور" },
      question: "پشتیبانی بومی AI یعنی چه؟",
      answer: "Outpost رابط MCP خودش را با توکن‌های محدود و تأیید صریح عملیات حساس ارائه می‌دهد. دستیار مستقیماً با Outpost کار می‌کند و کلیک در پنل وب را تقلید نمی‌کند.",
    },
    clients: {
      eyebrow: "یک لینک. همهٔ پلتفرم‌های اصلی.",
      title: "اینترنت آزاد. هر دستگاه.",
      text: "Outpost با مجموعه‌ای رو‌به‌رشد از برنامه‌های VPN سازگار در iOS، macOS، Android، Windows و Linux کار می‌کند. برنامهٔ دلخواهتان را انتخاب و اتصال را با لینک یا کد QR اضافه کنید.",
      platforms: ["iOS", "macOS", "Android", "Windows", "Linux"],
    },
    compare: {
      eyebrow: "ابزارهای متفاوت برای کارهای متفاوت",
      title: "پنل مناسب کارتان را انتخاب کنید.",
      products: [
        { title: "Outpost", text: "VPN شخصی یا خانوادگی با مدیریت در مرورگر." },
        { title: "3x-ui", text: "پنل چندپروتکلی انعطاف‌پذیر برای کاربران حرفه‌ای." },
        { title: "Marzban", text: "پلتفرم پروکسی چندکاربره برای استقرارهای بزرگ‌تر." },
      ],
      question: "Outpost چه تفاوتی با 3x-ui و Marzban دارد؟",
      answer: "3x-ui یک پنل چندپروتکلی عمومی برای مدیران حرفه‌ای است و Marzban یک پلتفرم پروکسی چندکاربره. Outpost عمداً بر VPN شخصی یا خانوادگی تمرکز دارد: روند هدایت‌شده در مرورگر، مسیریابی مرکزی، لینک آماده برای برنامه‌ها و مدیریت بومی AI از طریق MCP.",
    },
    trust: {
      eyebrow: "سرور شما. کنترل شما.",
      title: "خصوصی در طراحی. زیر کنترل شما.",
      points: [
        { title: "متن‌باز", text: "شفاف و قابل ممیزی." },
        { title: "VPS شما", text: "سرور و داده‌ها زیر کنترل شما هستند." },
        { title: "بدون بازرسی ترافیک", text: "Outpost ترافیک شما را بررسی نمی‌کند." },
        { title: "آماده برای AI", text: "Outpost را با MCP بومی نصب و مدیریت کنید." },
      ],
    },
  },
};
