import { nowIso, type RulesDatabase } from "./db";
import { hashToken, type RulesAuth } from "./auth";
import type { RulesStore } from "./rules";

export function seedRulesDemo(db: RulesDatabase, auth: RulesAuth, rules: RulesStore) {
  if (rules.draft().length > 0) return;

  const sampleRules = [
    { action: "BLOCK", matcher: "GEOSITE", value: "category-ads-all", group: "Реклама", enabled: true },
    { action: "DIRECT", matcher: "GEOSITE", value: "tld-ru", group: "Российские домены и IP", enabled: true },
    { action: "DIRECT", matcher: "GEOSITE", value: "category-ru", group: "Российские домены и IP", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "ru", group: "Российские домены и IP", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "xn--p1ai", group: "Российские домены и IP", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "mos-gorsud.co", group: "Российские домены и IP", enabled: true },
    { action: "DIRECT", matcher: "GEOIP", value: "ru", group: "Российские домены и IP", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "sberbank.com", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "sberbank-tele.com", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "sber.me", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "sberpay.app", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "t-bank-app.su", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "tbank-online.com", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "tbank-online.su", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "DOMAIN", value: "gw-tinkoff.com", group: "Банки (Сбер, Т-Банк)", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "yandex", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "ya.ru", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "yandex.com", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "yandex.net", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "yandexcloud.net", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "yastatic.net", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "yadi.sk", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "kinopoisk-ru.clstorage.net", group: "Яндекс", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "vk.com", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "vk.me", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "vkuser.net", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "userapi.com", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "vk-cdn.net", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "vk-portal.net", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "mycdn.me", group: "VK и соцсети", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "wbstatic.net", group: "Маркетплейсы и сервисы", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "wbcontent.net", group: "Маркетплейсы и сервисы", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "ozonusercontent.com", group: "Маркетплейсы и сервисы", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "avito.st", group: "Маркетплейсы и сервисы", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "2gis.com", group: "Маркетплейсы и сервисы", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "mvideo.edna.io", group: "Маркетплейсы и сервисы", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "kino.pub", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "kino.watch", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "kinopub.online", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "kpdl.link", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "cdn2cdn.com", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "cdn2site.com", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "smarttvcdn.online", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "support-kp.com", group: "Кинопаб", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "deepseek.com", group: "Китайские сервисы и AI", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "qwen.ai", group: "Китайские сервисы и AI", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "kimi.ai", group: "Китайские сервисы и AI", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "z.ai", group: "Китайские сервисы и AI", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "aliyun.com", group: "Китайские сервисы и AI", enabled: true },
    { action: "DIRECT", matcher: "IP_CIDR", value: "100.64.0.0/10", group: "Служебные сети и IP", enabled: true },
    { action: "DIRECT", matcher: "IP_CIDR", value: "169.254.0.0/16", group: "Служебные сети и IP", enabled: true },
    { action: "DIRECT", matcher: "IP_CIDR", value: "224.0.0.0/4", group: "Служебные сети и IP", enabled: true },
    { action: "DIRECT", matcher: "IP_CIDR", value: "fc00::/7", group: "Служебные сети и IP", enabled: true },
    { action: "DIRECT", matcher: "IP_CIDR", value: "fe80::/10", group: "Служебные сети и IP", enabled: true },
    { action: "DIRECT", matcher: "DOMAIN", value: "fonts.googleapis.com", group: "Шрифты и утилиты", enabled: true },
    { action: "DIRECT", matcher: "DOMAIN", value: "fonts.gstatic.com", group: "Шрифты и утилиты", enabled: true },
    { action: "DIRECT", matcher: "SUFFIX", value: "ipify.org", group: "Шрифты и утилиты", enabled: true },
  ] as const;

  rules.importRules({ mode: "replace", rules: [...sampleRules] }, "demo");
  rules.publish("Initial demo rules", "demo");
  rules.add({ action: "DIRECT", matcher: "DOMAIN", value: "lkfl2.nalog.ru", group: "Российские домены и IP", enabled: true }, "demo");
  rules.publish("Add tax portal example", "owner");

  const now = nowIso();
  const servers = [
    { name: "outpost.semenova.icu", ip: "89.187.25.42", version: 2, minsAgo: 4 },
    { name: "outpost2.leaderbo.com", ip: "82.38.15.188", version: 2, minsAgo: 6 },
    { name: "outpost3.leaderbo.com", ip: "194.187.165.80", version: 2, minsAgo: 2 },
  ];
  for (const s of servers) {
    const fetched = new Date(Date.now() - s.minsAgo * 60_000).toISOString();
    db.raw.query(`
      INSERT INTO feed_tokens (id, name, token_hash, last_version, last_fetched_at, last_ip, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), s.name, hashToken(`demo-${s.name}`), s.version, fetched, s.ip, now);
  }

  if (!auth.owner()) {
    const ownerId = crypto.randomUUID();
    db.raw.query("INSERT INTO owners (id, created_at, updated_at) VALUES (?, ?, ?)").run(ownerId, now, now);
    db.raw.query(`
      INSERT INTO passkeys (id, owner_id, label, public_key, counter, transports_json, device_type, backed_up, created_at, last_used_at)
      VALUES (?, ?, ?, ?, 0, '["internal"]', 'multiDevice', 1, ?, ?)
    `).run("demo-passkey", ownerId, "MacBook Pro · Touch ID", new Uint8Array([1, 2, 3]), now, now);
    db.raw.query(`
      INSERT INTO api_tokens (id, name, token_hash, scopes_json, created_at, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), "Manifest MCP", hashToken("demo-mcp-token"), JSON.stringify(["rules:read", "rules:write", "feeds:read"]), now, now);
  }
}
