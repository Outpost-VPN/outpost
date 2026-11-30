export type LocaleId = "en" | "ru" | "zh" | "fa";
export type PageId = "home" | "how" | "install" | "connect" | "routing" | "operations" | "security" | "troubleshooting" | "privacy";

export interface Locale {
  id: LocaleId;
  lang: string;
  dir: "ltr" | "rtl";
  flag: string;
  label: string;
  short: string;
}

export interface Page {
  id: PageId;
  path: string;
  docs: boolean;
}

export const origin = "https://outpostvpn.xyz";
export const repositorySlug = "Outpost-VPN/outpost-vpn-server";
export const repository = `https://github.com/${repositorySlug}`;
export const releasesApi = `https://api.github.com/repos/${repositorySlug}/releases?per_page=30`;
export const postinstall = `${origin}/install.sh`;
export const install = `curl -fsSLo /tmp/outpost-install ${postinstall} && sudo bash /tmp/outpost-install`;

export const locales: Locale[] = [
  { id: "en", lang: "en", dir: "ltr", flag: "🇬🇧", label: "English", short: "EN" },
  { id: "ru", lang: "ru", dir: "ltr", flag: "🇷🇺", label: "Русский", short: "RU" },
  { id: "zh", lang: "zh-Hans", dir: "ltr", flag: "🇨🇳", label: "简体中文", short: "中文" },
  { id: "fa", lang: "fa", dir: "rtl", flag: "🇮🇷", label: "فارسی", short: "فا" },
];

export const pages: Page[] = [
  { id: "home", path: "", docs: false },
  { id: "how", path: "docs/how-it-works", docs: true },
  { id: "install", path: "docs/install", docs: true },
  { id: "connect", path: "docs/first-connection", docs: true },
  { id: "routing", path: "docs/routing", docs: true },
  { id: "operations", path: "docs/operations", docs: true },
  { id: "security", path: "docs/security", docs: true },
  { id: "troubleshooting", path: "docs/troubleshooting", docs: true },
  { id: "privacy", path: "privacy", docs: false },
];

export const docPages = pages.filter((page) => page.docs);

export function href(locale: LocaleId, page: PageId): string {
  const item = pages.find((candidate) => candidate.id === page) ?? pages[0]!;
  const prefix = locale === "en" ? "" : `/${locale}`;
  return item.path ? `${prefix}/${item.path}/` : `${prefix}/`;
}

export function parse(pathname: string): { locale: Locale; page: Page | null } {
  const parts = pathname.split("/").filter(Boolean);
  const localized = locales.find((locale) => locale.id !== "en" && locale.id === parts[0]);
  const locale = localized ?? locales[0]!;
  const path = (localized ? parts.slice(1) : parts).join("/");
  const page = pages.find((candidate) => candidate.path === path) ?? null;
  return { locale, page };
}
