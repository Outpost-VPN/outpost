import type { Copy } from "../content";

const copy: Copy = {
  meta: {
    title: "Outpost VPN — your VPN, on your server",
    description: "A private, resilient VPN on your own server. Install Outpost on a clean Ubuntu VPS and connect the people and devices you care about.",
  },
  nav: { features: "Why Outpost", works: "How it works", docs: "Docs", install: "Install", github: "GitHub", menu: "Menu" },
  common: { beta: "Stable", read: "Read the docs", copy: "Copy", copied: "Copied", requirements: "What you need", language: "Language", home: "Home" },
  hero: {
    eyebrow: "A self-hosted VPN made understandable",
    title: "Your VPN.",
    accent: "Your server.",
    text: "Outpost turns a clean VPS into a private connection for your phone, laptop, family, and friends — with a guided setup and a panel you can actually understand.",
    primary: "Install Outpost",
    secondary: "See how it works",
    note: "Free and open source. You only pay for your VPS and optional domain.",
  },
  proof: ["One-command setup", "Five proxy engines", "No browsing history", "Signed releases"],
  benefits: {
    eyebrow: "Why Outpost",
    title: "Private infrastructure without the usual pain",
    text: "You keep control of the server while Outpost handles the moving parts.",
    items: [
      { icon: "server", title: "Your own server", text: "No shared commercial VPN account. Your connection runs on a VPS you choose and control." },
      { icon: "signal", title: "Built for difficult networks", text: "Starts with Hysteria 2 (UDP) and VLESS over XHTTP or gRPC (TCP), with optional Mihomo, sing-box, and AmneziaWG 3.1 engines for extra transports." },
      { icon: "link", title: "One link per connection", text: "Import a ready profile into compatible apps instead of typing protocol settings by hand." },
      { icon: "route", title: "Smart routing", text: "Send only the traffic that needs it through the server. Keep local and available services direct." },
      { icon: "eye", title: "No destination history", text: "Outpost tracks connection traffic totals and health, not the websites people visit." },
      { icon: "panel", title: "A calm control panel", text: "See health, connections, routes, updates, backups, and security in one place." },
    ],
  },
  steps: {
    eyebrow: "How it works",
    title: "From an empty server to a working connection",
    text: "No Docker maze and no protocol configuration files to edit.",
    items: [
      { title: "Get a clean VPS", text: "Choose an Ubuntu 24.04 amd64 server with a public IPv4 address and open ports 80 and 443." },
      { title: "Run one command", text: "Paste the signed installer into your provider's web console. Outpost verifies and configures the release." },
      { title: "Finish in the browser", text: "Choose a hostname, create a passkey, add a connection, and import its link on your devices." },
    ],
  },
  preview: { title: "Good evening", subtitle: "Everything is working normally.", status: "System healthy", connections: "Connections", routes: "Routes", traffic: "Traffic this month", online: "online", healthy: "All services operational", primary: "Hysteria 2 · primary", fallback: "VLESS · fallback" },
  control: {
    eyebrow: "Control without micromanagement",
    title: "The technical details are there when you need them",
    text: "Outpost keeps the everyday path simple and still gives the owner real operational control.",
    points: ["Passkey sign-in, admin invites, and scoped API tokens", "Draft, publish, roll back, and subscribe to shared routing rules", "Health monitoring, network diagnostics, and incident history", "Signed updates, independent engine upgrades, and encrypted backup/restore"],
  },
  privacy: {
    eyebrow: "Clear privacy boundaries",
    title: "We would rather be precise than make impossible promises",
    text: "Outpost reduces trust in a VPN company, but it is not an invisibility cloak. You still choose and trust your VPS provider.",
    points: [
      { icon: "check", title: "Outpost does not store browsing history", text: "Destination domains, URLs, credentials, tokens, and subscription secrets are excluded from the journal." },
      { icon: "shield", title: "Releases are verified before install", text: "The bootstrap checks a detached Minisign signature and every file checksum before activation." },
      { icon: "info", title: "No guarantee against every block", text: "Network filtering changes. A different provider, address, or route may still be necessary." },
    ],
    link: "Read privacy and limitations",
  },
  setup: {
    eyebrow: "Install Outpost",
    title: "Start with a clean Ubuntu server",
    text: "The installer downloads the latest signed release, configures the firewall and services, then makes the fixed https://SERVER_IP/ setup address available.",
    needs: ["Ubuntu 24.04 amd64", "Public IPv4 address", "TCP 80 and 443 available", "UDP 443 available"],
    action: "Installation guide",
    warning: "Use a dedicated server you can reinstall and keep an encrypted backup stored off the VPS.",
  },
  faq: {
    eyebrow: "Questions",
    title: "The important things, upfront",
    items: [
      { question: "Is Outpost a VPN service?", answer: "No. Outpost is software you install on a VPS. There is no Outpost traffic network or monthly VPN subscription." },
      { question: "Do I need to understand VPN engines and protocols?", answer: "Not for the normal setup. Outpost installs Hysteria 2 and Xray by default, lets you add Mihomo, sing-box, and AmneziaWG 3.1 from the panel, and produces ready client subscriptions." },
      { question: "Which devices can connect?", answer: "Outpost produces Mihomo, sing-box, and Xray profiles (plus URI links, NaiveProxy JSON, and AmneziaWG .conf exports) for apps on macOS, Windows, Linux, Android, and iOS." },
      { question: "Do I need a domain?", answer: "You can choose a free hostname during setup or use a domain you already own." },
      { question: "Does Outpost make me anonymous?", answer: "No. It protects traffic between your device and server and gives you control of the VPN endpoint. Your VPS provider and destination services still see relevant metadata." },
    ],
  },
  footer: { text: "A private connection for the people and devices you care about.", product: "Product", resources: "Resources", legal: "Legal", license: "AGPL-3.0-only", privacy: "Privacy & limitations" },
  docs: {
    how: { eyebrow: "Documentation", title: "How Outpost VPN works", description: "A web control panel for five proxy engines that brings connections, routing, traffic, diagnostics, configuration, and server operations into one place.", sections: [
      { title: "A control panel, not a new protocol", text: ["Outpost installs Hysteria 2 (UDP) and Xray-core (VLESS over XHTTP and gRPC on TCP) by default, and supports optional Mihomo (AnyTLS, TrustTunnel, plus experimental Sudoku and Mieru), sing-box (Naive), and AmneziaWG 3.1 engines. It keeps their credentials, firewall rules, and systemd services coordinated as one understandable system, and lets you configure connection methods separately from engine installation."] },
      { title: "Configure the engines in the browser", text: ["The guided settings cover everyday setup, including transport priority, port hopping, obfuscation, and optional protocols. When deeper control is needed, the panel also lets you edit configuration templates for each installed engine, preview and validate the changes, and apply them with automatic rollback if a service fails to come back healthy."] },
      { title: "Manage connections and subscriptions", text: ["Create, suspend, rotate, and archive connections from the web interface. Each connection gets one stable subscription link that compatible apps can turn into Mihomo, sing-box, or Xray profiles (including modern variants for newer protocols) or URI links, plus native NaiveProxy JSON and AmneziaWG .conf exports — without exposing engine credentials in the panel."] },
      { title: "Publish routing from one place", text: ["Local routing changes move through draft, review, publish, and rollback. You can also subscribe to a shared HTTPS route feed (for example, from Outpost Rules Server) and merge it with local overrides. Compatible clients receive the active rules from the same subscription link without editing every device."] },
      { title: "See traffic, health, and diagnostics without browsing logs", text: ["Outpost collects aggregate traffic and online state across installed engines per connection, plus service, port, CPU/RAM/disk, TLS, and protocol health. Built-in network diagnostics run bounded DNS, TCP, TLS, HTTP, ICMP, and throughput checks without storing a history of visited destinations."] },
      { title: "Operate the whole server with AI", text: ["The same panel manages signed Outpost releases, independent engine installs and updates, encrypted backups, recovery, domains, and security events. Native MCP at /api/v1/mcp lets an AI assistant inspect status, run diagnostics, manage connections, methods, and routes, and prepare sensitive operations that require scoped tokens and explicit preview/confirm."] },
    ] },
    install: { eyebrow: "Documentation", title: "Install Outpost", description: "Install automatically while creating a VPS, or connect to an existing clean server and run one command.", sections: [
      { title: "Server requirements", text: ["Use a clean Ubuntu 24.04 amd64 VPS with a public IPv4 address."], bullets: ["At least 1 GB RAM and 10 GB free disk", "TCP ports 22, 80, and 443 reachable", "UDP port 443 reachable (optional engines open extra ports such as TCP 1443, 2443, 3443, 4443, TCP/UDP 5443, or UDP 51820 when enabled)", "No existing web server or VPN on TCP or UDP ports 80/443"] },
      { title: "Option 1: Install while creating the VPS", text: ["If the provider accepts a Post-install script URL, paste the link below while creating or reinstalling the VPS. Outpost installs automatically when the server first starts."], commands: ["postinstall"], note: "Field names vary by provider. Choose the field that accepts the URL of a startup script." },
      { title: "Option 2: Install on a running VPS", text: ["Open a terminal and connect as root over SSH, or use the provider's web console. Replace SERVER_IP with the public address, then run the installer command."], commands: ["ssh", "install"], note: "The installer downloads the script to a file, verifies the signed release, and then performs the installation as root." },
      { title: "Continue in the browser", text: ["When installation finishes, open https://SERVER_IP/ in your browser. Choose a free hostname or your own domain, wait for DNS and the final certificate, then create the owner passkey on the permanent domain."], note: "The IP address is the fixed setup entry point, not a one-time installation link." },
    ] },
    connect: { eyebrow: "Documentation", title: "Create the first connection", description: "Give a connection a name, then import one ready link on each device.", sections: [
      { title: "Create", text: ["Open Connections, choose Add connection, and use a recognizable name such as Family or My devices. Outpost generates one credential set and universal subscription link."] },
      { title: "Choose an app", text: ["The connection screen recommends compatible apps for the current platform (Mihomo, sing-box, and Xray clients) with copy, QR, and deep-link actions where supported. Advanced exports also provide modern profile variants, URI links, NaiveProxy JSON, and AmneziaWG .conf files."] },
      { title: "Import and verify", text: ["Import the link, enable the profile, and open a site that is routed through the proxy. The connection will appear online after traffic reaches the server."], note: "Anyone with the link can use the connection. Rotate it immediately if it is exposed." },
    ] },
    routing: { eyebrow: "Documentation", title: "Routing", description: "Decide which traffic is direct, proxied, or blocked centrally — with local revisions and optional shared route subscriptions.", sections: [
      { title: "Three actions", text: ["DIRECT uses the device's normal network, PROXY sends traffic through Outpost, and BLOCK rejects it. Rules match domains, suffixes, IP/CIDR ranges, GeoSite, or GeoIP categories from top to bottom."], bullets: ["Keep local networks direct", "Proxy destinations that need the server", "Block unwanted protocols or destinations"] },
      { title: "Draft, publish, and roll back", text: ["Local changes stay in a draft until you review and publish a versioned revision. Previous revisions remain available for rollback. Compatible full profiles (Mihomo, sing-box, and Xray) receive published rules through the same subscription link; standalone NaiveProxy JSON and AmneziaWG .conf exports do not embed routing rules."], note: "Keep a broad final rule. A list without a matching fallback can produce surprising connectivity." },
      { title: "Shared route subscriptions", text: ["If you manage more than one server, you can subscribe to a versioned HTTPS route feed — such as Outpost Rules Server — with an optional bearer token and polling interval. Incoming rules are validated and merged with your local rules, which always take priority."] },
    ] },
    operations: { eyebrow: "Documentation", title: "Operations and recovery", description: "Know what is healthy, keep updates controlled, and maintain a portable backup.", sections: [
      { title: "Health and diagnostics", text: ["Home, Engines, and Protocols show server resources, TLS, GeoIP/Geosite rule bundles, Outpost and Nginx services, and every installed proxy engine (Hysteria 2, Xray, Mihomo, sing-box, and AmneziaWG 3.1). Bounded network diagnostics are started via the HTTP API or MCP (diagnostic_run); client-side runs use outpostctl diagnose --operation <UUID> --interface <if>."] },
      { title: "Updates", text: ["Outpost downloads Minisign-verified immutable releases and keeps the previous version for automatic rollback if an update fails. Individual proxy engines can also be checked, installed, and updated independently with SHA-256 verification."] },
      { title: "Backups", text: ["Create an encrypted age backup after initial setup and after important configuration changes. Store the archive away from the VPS. Runtime engine binaries are intentionally excluded from backups."], bullets: ["SQLite database, master key, and mutable settings", "Environment, Nginx configuration, and private engine configs", "Owner access and published routing state"] },
    ] },
    security: { eyebrow: "Documentation", title: "Security model", description: "What Outpost protects, records, and deliberately refuses to do.", sections: [
      { title: "Owner access", text: ["The panel uses WebAuthn passkeys. From Access you can create single-use, 24-hour invitations for trusted administrators to register their own passkeys; revoking a passkey also ends its sessions. Scoped API tokens are available for automation and MCP, and can be revoked independently."] },
      { title: "Server boundary", text: ["Outpost runs unprivileged behind Nginx. A small allowlisted root agent performs only fixed maintenance actions over a local Unix socket."] },
      { title: "Logs and traffic", text: ["Operational events and aggregate connection traffic are retained. Browsing destinations, raw credentials, subscription tokens, and secret transport paths are redacted or never logged."] },
    ] },
    troubleshooting: { eyebrow: "Documentation", title: "Troubleshooting", description: "The common installation and connection failures, in the order worth checking.", sections: [
      { title: "Installer stops before setup", text: ["Confirm the server is Ubuntu 24.04 amd64, TCP and UDP ports 80 and 443 are not already occupied, DNS works, and outbound HTTPS is available."] },
      { title: "Domain does not finalize", text: ["Check that the shown A record points directly to the server IPv4, wait for DNS propagation, and verify no proxy/CDN is hiding the origin during setup."] },
      { title: "A device cannot connect", text: ["Refresh the subscription, make sure the app supports the enabled protocol (some transports require modern Mihomo or sing-box profiles, or dedicated NaiveProxy/AmneziaWG exports), test both mobile and Wi-Fi networks, and check Engines, Protocols, and Journal for a specific failure. You can also start bounded network diagnostics via the HTTP API or MCP (diagnostic_run), with optional client-side execution via outpostctl diagnose --operation <UUID> --interface <if>."], note: "Some networks block entire hosting ranges. Changing only the protocol on the same server address may not help." },
    ] },
    privacy: { eyebrow: "Legal", title: "Privacy and limitations", description: "What this website and Outpost collect — and what self-hosting cannot promise.", sections: [
      { title: "This website", text: ["outpostvpn.xyz has no accounts, forms, analytics, advertising, third-party fonts, or tracking scripts. Cloudflare necessarily processes network requests to serve the static files."] },
      { title: "Your Outpost server", text: ["Outpost stores operational state, connection credentials, aggregate traffic, and security events needed to run the service. It does not store browsing history or destination logs."] },
      { title: "Limitations", text: ["Outpost is not an anonymity network and cannot guarantee access through every filtering system. Your VPS provider, network operator, and destination services may observe metadata relevant to their part of the connection."] },
    ] },
  },
  notfound: { title: "This outpost is not on the map", text: "The page may have moved, or the address is incomplete.", action: "Return home" },
};

export default copy;
