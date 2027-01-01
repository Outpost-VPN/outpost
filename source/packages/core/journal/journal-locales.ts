import { engineName, serviceName } from "@outpost/shared/engines";
import type { Locale } from "@outpost/shared/i18n";

type Data = Record<string, unknown>;

const titles: Record<Exclude<Locale, "ru">, Record<string, string>> = {
  en: {
    "method.configured": "Connection methods changed",
    "method.reordered": "Connection method priority changed",
    "connection.created": "Connection created",
    "connection.updated": "Connection updated",
    "connection.activated": "Connection ready",
    "connection.rotation_started": "Credential rotation started",
    "connection.rotated": "Credentials rotated",
    "connection.rotation_failed": "Credential rotation failed",
    "connection.suspended": "Connection suspended",
    "connection.resumed": "Connection resumed",
    "connection.archived": "Connection archived",
    "connection.first_used": "Link used for the first time",
    "connection.first_seen": "Connection active for the first time",
    "connection.offline_long": "Connection has not been used for a while",
    "connection.returned": "Connection active again",
    "routes.published": "Route revision #{version} published",
    "routes.rolled_back": "Routes rolled back to revision #{version}",
    "routes.neutralized": "Regional system routes removed",
    "routes.subscription_synced": "Route subscription updated (revision #{version})",
    "rulesets.updated": "GeoIP/Geosite updated to {version}",
    "rulesets.update_failed": "GeoIP/Geosite update failed",
    "engine.order_changed": "Engine connection order changed",
    "engine.config_applied": "{engine} configuration applied",
    "engine.config_rolled_back": "{engine} configuration restored",
    "engine.telemetry_unavailable": "{engine} telemetry unavailable",
    "engine.telemetry_restored": "{engine} telemetry restored",
    "backup.started": "Backup started",
    "backup.created": "Backup created",
    "backup.failed": "Backup failed",
    "service.restart_started": "Restarting {service}",
    "service.restarted": "{service} restarted",
    "service.restart_failed": "Failed to restart {service}",
    "service.start_started": "Starting {service}",
    "service.started": "{service} started",
    "service.start_failed": "Failed to start {service}",
    "service.stop_started": "Stopping {service}",
    "service.stopped": "{service} stopped",
    "service.stop_failed": "Failed to stop {service}",
    "service.unavailable": "{service} unavailable",
    "service.restored": "{service} is running again",
    "nginx.reload_started": "Reloading Nginx",
    "nginx.reloaded": "Nginx reloaded",
    "nginx.reload_failed": "Failed to reload Nginx",
    "engine.update_started": "Updating {engine}",
    "engine.updated": "{engine} updated",
    "engine.update_failed": "Failed to update {engine}",
    "app.update_started": "Updating Outpost",
    "app.updated": "Outpost updated",
    "app.update_failed": "Failed to update Outpost",
    "auth.login_succeeded": "Owner signed in",
    "passkey.registered": "Passkey registered",
    "passkey.revoked": "Passkey revoked",
    "session.revoked": "Session ended",
    "sessions.revoked_others": "Other sessions ended",
    "token.created": "API token created",
    "token.revoked": "API token revoked",
    "bootstrap.reset": "Owner setup reset",
    "system.disk_warning": "Disk space is running low",
    "system.disk_critical": "Disk space is critically low",
    "system.disk_restored": "Free disk space restored",
    "system.tls_warning": "TLS certificate expires soon",
    "system.tls_critical": "TLS certificate needs an urgent renewal",
    "system.tls_restored": "TLS certificate is healthy again",
  },
  "zh-CN": {
    "method.configured": "连接方式已更改",
    "method.reordered": "连接方式优先级已更改",
    "connection.created": "已创建连接",
    "connection.updated": "已更新连接",
    "connection.activated": "连接已就绪",
    "connection.rotation_started": "已开始轮换凭据",
    "connection.rotated": "已轮换凭据",
    "connection.rotation_failed": "凭据轮换失败",
    "connection.suspended": "已暂停连接",
    "connection.resumed": "已恢复连接",
    "connection.archived": "连接已归档",
    "connection.first_used": "链接首次使用",
    "connection.first_seen": "连接首次活跃",
    "connection.offline_long": "连接已有一段时间未使用",
    "connection.returned": "连接再次活跃",
    "routes.published": "已发布路由修订版 #{version}",
    "routes.rolled_back": "路由已回滚到修订版 #{version}",
    "routes.neutralized": "已删除区域系统路由",
    "routes.subscription_synced": "已更新路由订阅（修订版 #{version}）",
    "rulesets.updated": "GeoIP/Geosite 已更新至 {version}",
    "rulesets.update_failed": "GeoIP/Geosite 更新失败",
    "engine.order_changed": "已更改引擎连接顺序",
    "engine.config_applied": "已应用 {engine} 配置",
    "engine.config_rolled_back": "已恢复 {engine} 配置",
    "engine.telemetry_unavailable": "{engine} 遥测不可用",
    "engine.telemetry_restored": "{engine} 遥测已恢复",
    "backup.started": "已开始创建备份",
    "backup.created": "已创建备份",
    "backup.failed": "备份失败",
    "service.restart_started": "正在重启 {service}",
    "service.restarted": "{service} 已重启",
    "service.restart_failed": "重启 {service} 失败",
    "service.start_started": "正在启动 {service}",
    "service.started": "{service} 已启动",
    "service.start_failed": "启动 {service} 失败",
    "service.stop_started": "正在停止 {service}",
    "service.stopped": "{service} 已停止",
    "service.stop_failed": "停止 {service} 失败",
    "service.unavailable": "{service} 不可用",
    "service.restored": "{service} 已恢复运行",
    "nginx.reload_started": "正在重新加载 Nginx",
    "nginx.reloaded": "Nginx 已重新加载",
    "nginx.reload_failed": "重新加载 Nginx 失败",
    "engine.update_started": "正在更新 {engine}",
    "engine.updated": "{engine} 已更新",
    "engine.update_failed": "更新 {engine} 失败",
    "app.update_started": "正在更新 Outpost",
    "app.updated": "Outpost 已更新",
    "app.update_failed": "更新 Outpost 失败",
    "auth.login_succeeded": "所有者已登录",
    "passkey.registered": "已注册通行密钥",
    "passkey.revoked": "已撤销通行密钥",
    "session.revoked": "会话已结束",
    "sessions.revoked_others": "其他会话已结束",
    "token.created": "已创建 API 令牌",
    "token.revoked": "已撤销 API 令牌",
    "bootstrap.reset": "已重置所有者设置",
    "system.disk_warning": "磁盘空间即将不足",
    "system.disk_critical": "磁盘空间严重不足",
    "system.disk_restored": "磁盘可用空间已恢复",
    "system.tls_warning": "TLS 证书即将过期",
    "system.tls_critical": "TLS 证书需要紧急更新",
    "system.tls_restored": "TLS 证书已恢复正常",
  },
  fa: {
    "method.configured": "روش‌های اتصال تغییر کرد",
    "method.reordered": "اولویت روش‌های اتصال تغییر کرد",
    "connection.created": "اتصال ایجاد شد",
    "connection.updated": "اتصال به‌روزرسانی شد",
    "connection.activated": "اتصال آماده است",
    "connection.rotation_started": "تعویض اطلاعات اتصال آغاز شد",
    "connection.rotated": "اطلاعات اتصال تعویض شد",
    "connection.rotation_failed": "تعویض اطلاعات اتصال ناموفق بود",
    "connection.suspended": "اتصال به حالت تعلیق درآمد",
    "connection.resumed": "اتصال از سر گرفته شد",
    "connection.archived": "اتصال بایگانی شد",
    "connection.first_used": "پیوند برای نخستین بار استفاده شد",
    "connection.first_seen": "اتصال برای نخستین بار فعال شد",
    "connection.offline_long": "مدتی است از اتصال استفاده نشده",
    "connection.returned": "اتصال دوباره فعال شد",
    "routes.published": "بازبینی مسیر #{version} منتشر شد",
    "routes.rolled_back": "مسیرها به بازبینی #{version} بازگردانده شدند",
    "routes.neutralized": "مسیرهای منطقه‌ای سیستم حذف شدند",
    "routes.subscription_synced": "اشتراک قوانین به‌روزرسانی شد (بازبینی #{version})",
    "rulesets.updated": "GeoIP/Geosite به {version} به‌روزرسانی شد",
    "rulesets.update_failed": "به‌روزرسانی GeoIP/Geosite ناموفق بود",
    "engine.order_changed": "ترتیب اتصال موتورها تغییر کرد",
    "engine.config_applied": "پیکربندی {engine} اعمال شد",
    "engine.config_rolled_back": "پیکربندی {engine} بازیابی شد",
    "engine.telemetry_unavailable": "داده‌های دورسنجی {engine} در دسترس نیست",
    "engine.telemetry_restored": "داده‌های دورسنجی {engine} بازیابی شد",
    "backup.started": "تهیهٔ پشتیبان آغاز شد",
    "backup.created": "نسخهٔ پشتیبان ایجاد شد",
    "backup.failed": "تهیهٔ پشتیبان ناموفق بود",
    "service.restart_started": "راه‌اندازی مجدد {service} آغاز شد",
    "service.restarted": "{service} راه‌اندازی مجدد شد",
    "service.restart_failed": "راه‌اندازی مجدد {service} ناموفق بود",
    "service.start_started": "اجرای {service} آغاز شد",
    "service.started": "{service} اجرا شد",
    "service.start_failed": "اجرای {service} ناموفق بود",
    "service.stop_started": "توقف {service} آغاز شد",
    "service.stopped": "{service} متوقف شد",
    "service.stop_failed": "توقف {service} ناموفق بود",
    "service.unavailable": "{service} در دسترس نیست",
    "service.restored": "{service} دوباره فعال شد",
    "nginx.reload_started": "بارگذاری مجدد Nginx آغاز شد",
    "nginx.reloaded": "Nginx دوباره بارگذاری شد",
    "nginx.reload_failed": "بارگذاری مجدد Nginx ناموفق بود",
    "engine.update_started": "به‌روزرسانی {engine} آغاز شد",
    "engine.updated": "{engine} به‌روزرسانی شد",
    "engine.update_failed": "به‌روزرسانی {engine} ناموفق بود",
    "app.update_started": "به‌روزرسانی Outpost آغاز شد",
    "app.updated": "Outpost به‌روزرسانی شد",
    "app.update_failed": "به‌روزرسانی Outpost ناموفق بود",
    "auth.login_succeeded": "مالک وارد پنل شد",
    "passkey.registered": "کلید عبور ثبت شد",
    "passkey.revoked": "کلید عبور لغو شد",
    "session.revoked": "نشست پایان یافت",
    "sessions.revoked_others": "نشست‌های دیگر پایان یافتند",
    "token.created": "توکن API ایجاد شد",
    "token.revoked": "توکن API لغو شد",
    "bootstrap.reset": "راه‌اندازی مالک بازنشانی شد",
    "system.disk_warning": "فضای دیسک رو به اتمام است",
    "system.disk_critical": "فضای دیسک بسیار کم است",
    "system.disk_restored": "فضای آزاد دیسک بازیابی شد",
    "system.tls_warning": "گواهی TLS به‌زودی منقضی می‌شود",
    "system.tls_critical": "گواهی TLS به تمدید فوری نیاز دارد",
    "system.tls_restored": "گواهی TLS دوباره سالم است",
  },
};

const actors: Record<Exclude<Locale, "ru">, Record<string, string>> = {
  en: { "Владелец": "Owner", "Система": "System", "Командная строка сервера": "Server command line", "Мониторинг": "Monitoring", "Телеметрия": "Telemetry", "Демо-режим": "Demo mode", "Подключение": "Connection", "Обновление наборов правил": "Ruleset updater", "Проверка обновлений": "Update checker", "Подписка на правила": "Route subscription", "Неизвестный источник": "Unknown source" },
  "zh-CN": { "Владелец": "所有者", "Система": "系统", "Командная строка сервера": "服务器命令行", "Мониторинг": "监控", "Телеметрия": "遥测", "Демо-режим": "演示模式", "Подключение": "连接", "Обновление наборов правил": "规则集更新程序", "Проверка обновлений": "更新检查程序", "Подписка на правила": "路由订阅", "Неизвестный источник": "未知来源" },
  fa: { "Владелец": "مالک", "Система": "سیستم", "Командная строка сервера": "خط فرمان سرور", "Мониторинг": "پایش", "Телеметрия": "دورسنجی", "Демо-режим": "حالت نمایشی", "Подключение": "اتصال", "Обновление наборов правил": "به‌روزرسانی مجموعهٔ قوانین", "Проверка обновлений": "بررسی به‌روزرسانی", "Подписка на правила": "اشتراک قوانین", "Неизвестный источник": "منبع ناشناخته" },
};

export function journalPresentation(type: string, data: Data, language: Locale, fallbackTitle: string, fallbackDescription: string) {
  if (language === "ru") return { title: fallbackTitle, description: fallbackDescription };
  const template = titles[language][type] ?? type;
  const title = interpolate(template, data);
  return { title, description: description(type, data, language, fallbackDescription) };
}

export function journalActor(label: string, language: Locale) {
  if (language === "ru") return label;
  if (label.startsWith("API-токен «")) {
    const inner = label.slice("API-токен «".length).replace(/»$/, "");
    if (language === "en") return `API token “${inner}”`;
    if (language === "zh-CN") return `API 令牌“${inner}”`;
    return `توکن API «${inner}»`;
  }
  return actors[language][label] ?? label;
}

const uaLabels: Record<Exclude<Locale, "ru">, Record<string, string>> = {
  en: { "Неизвестный браузер": "Unknown browser", "Неизвестная система": "Unknown OS", "Другой браузер": "Other browser" },
  "zh-CN": { "Неизвестный браузер": "未知浏览器", "Неизвестная система": "未知系统", "Другой браузер": "其他浏览器" },
  fa: { "Неизвестный браузер": "مرورگر ناشناخته", "Неизвестная система": "سیستم‌عامل ناشناخته", "Другой браузер": "مرورگر دیگر" },
};

const rulesetErrors: Record<Exclude<Locale, "ru">, Record<string, string>> = {
  en: {
    "Индекс наборов недоступен": "Ruleset index is unavailable",
    "Подпись индекса наборов недействительна": "Ruleset index signature is invalid",
    "Архив наборов недоступен": "Ruleset bundle is unavailable",
    "Checksum архива наборов не совпал": "Ruleset bundle checksum mismatch",
    "Архив наборов повреждён": "Ruleset bundle is corrupted",
    "Архив наборов содержит небезопасные пути": "Ruleset bundle contains unsafe paths",
    "Не удалось распаковать наборы": "Failed to unpack rulesets",
    "Новый набор не содержит кодов опубликованных маршрутов": "New ruleset is missing codes used by published routes",
    "Некорректный индекс наборов": "Invalid ruleset index",
    "Некорректная версия наборов": "Invalid ruleset version",
    "Некорректное описание архива наборов": "Invalid ruleset bundle metadata",
    "Индекс наборов не содержит каталог кодов": "Ruleset index is missing the code catalog",
    "В архиве отсутствует geosite.dat": "Bundle is missing geosite.dat",
    "GeoSite-база на сервере повреждена или отсутствует": "GeoSite database on the server is corrupted or missing",
  },
  "zh-CN": {
    "Индекс наборов недоступен": "规则集索引不可用",
    "Подпись индекса наборов недействительна": "规则集索引签名无效",
    "Архив наборов недоступен": "规则集压缩包不可用",
    "Checksum архива наборов не совпал": "规则集压缩包校验和不匹配",
    "Архив наборов повреждён": "规则集压缩包已损坏",
    "Архив наборов содержит небезопасные пути": "规则集压缩包包含不安全路径",
    "Не удалось распаковать наборы": "解压规则集失败",
    "Новый набор не содержит кодов опубликованных маршрутов": "新规则集缺少已发布路由使用的代码",
    "Некорректный индекс наборов": "无效的规则集索引",
    "Некорректная версия наборов": "无效的规则集版本",
    "Некорректное описание архива наборов": "无效的规则集压缩包信息",
    "Индекс наборов не содержит каталог кодов": "规则集索引缺少代码目录",
    "В архиве отсутствует geosite.dat": "压缩包中缺少 geosite.dat",
    "GeoSite-база на сервере повреждена или отсутствует": "服务器上的 GeoSite 数据库已损坏或缺失",
  },
  fa: {
    "Индекс наборов недоступен": "نمایهٔ مجموعهٔ قوانین در دسترس نیست",
    "Подпись индекса наборов недействительна": "امضای نمایهٔ مجموعهٔ قوانین نامعتبر است",
    "Архив наборов недоступен": "بایگانی مجموعهٔ قوانین در دسترس نیست",
    "Checksum архива наборов не совпал": "مجموع کنترلی بایگانی مجموعهٔ قوانین مطابقت ندارد",
    "Архив наборов повреждён": "بایگانی مجموعهٔ قوانین آسیب دیده است",
    "Архив наборов содержит небезопасные пути": "بایگانی مجموعهٔ قوانین دارای مسیرهای ناامن است",
    "Не удалось распаковать наборы": "استخراج مجموعهٔ قوانین ناموفق بود",
    "Новый набор не содержит кодов опубликованных маршрутов": "مجموعهٔ جدید فاقد کدهای مورد نیاز مسیرهای منتشرشده است",
    "Некорректный индекс наборов": "نمایهٔ مجموعهٔ قوانین نامعتبر است",
    "Некорректная версия наборов": "نسخهٔ مجموعهٔ قوانین نامعتبر است",
    "Некорректное описание архива наборов": "اطلاعات بایگانی مجموعهٔ قوانین نامعتبر است",
    "Индекс наборов не содержит каталог кодов": "نمایهٔ مجموعهٔ قوانین فاقد فهرست کدها است",
    "В архиве отсутствует geosite.dat": "فایل geosite.dat در بایگانی وجود ندارد",
    "GeoSite-база на сервере повреждена или отсутствует": "پایگاه دادهٔ GeoSite روی سرور آسیب دیده یا موجود نیست",
  },
};

function translateRulesetError(message: string, language: Exclude<Locale, "ru">): string {
  const dict = rulesetErrors[language];
  if (dict[message]) return dict[message];
  const sep = message.indexOf(": ");
  if (sep > 0) {
    const head = message.slice(0, sep);
    const tail = message.slice(sep + 2);
    if (dict[head]) return `${dict[head]}: ${translateRulesetError(tail, language)}`;
  }
  const missingSite = message.match(/^GeoSite\.dat не содержит категории:\s*(.+)$/);
  if (missingSite) {
    return language === "en" ? `GeoSite.dat is missing categories: ${missingSite[1]}`
      : language === "zh-CN" ? `GeoSite.dat 缺少类别：${missingSite[1]}`
        : `فایل GeoSite.dat فاقد این دسته‌ها است: ${missingSite[1]}`;
  }
  const missingFile = message.match(/^В архиве отсутствует\s+(.+)$/);
  if (missingFile) {
    return language === "en" ? `Bundle is missing ${missingFile[1]}`
      : language === "zh-CN" ? `压缩包中缺少 ${missingFile[1]}`
        : `مورد ${missingFile[1]} در بایگانی وجود ندارد`;
  }
  const badSrs = message.match(/^Некорректная структура SRS для\s+(.+)$/);
  if (badSrs) {
    return language === "en" ? `Invalid SRS structure for ${badSrs[1]}`
      : language === "zh-CN" ? `${badSrs[1]} 的 SRS 结构无效`
        : `ساختار SRS برای ${badSrs[1]} نامعتبر است`;
  }
  const emptyCat = message.match(/^GeoSite-категория\s+(\S+)\s+не содержит доменных правил$/);
  if (emptyCat) {
    return language === "en" ? `GeoSite category ${emptyCat[1]} contains no domain rules`
      : language === "zh-CN" ? `GeoSite 类别 ${emptyCat[1]} 不包含域名规则`
        : `دستهٔ GeoSite با کد ${emptyCat[1]} هیچ قانون دامنه‌ای ندارد`;
  }
  return message;
}

function description(type: string, data: Data, language: Exclude<Locale, "ru">, fallback: string) {
  if (type === "rulesets.update_failed") {
    const raw = typeof data.error === "string" && data.error ? data.error : fallback;
    return raw ? translateRulesetError(raw, language) : "";
  }
  if (type === "routes.published") {
    const count = data.rulesCount ?? data.rules ?? "—";
    const rulesText = language === "en"
      ? `${count} ${count === 1 ? "rule" : "rules"}`
      : language === "zh-CN"
        ? `${count} 条规则`
        : `${count} قانون`;
    const parts = [rulesText];
    if (typeof data.note === "string" && data.note) parts.push(data.note);
    return parts.join(" · ");
  }
  if (type === "routes.subscription_synced") {
    const from = data.fromVersion ?? data.previousVersion;
    const to = data.version ?? data.toVersion;
    const parts: string[] = [];
    if (from != null && to != null) {
      parts.push(`${from} → ${to}`);
    } else if (to != null) {
      parts.push(`${language === "en" ? "Version" : language === "zh-CN" ? "版本" : "نسخه"} ${to}`);
    }
    if (data.rulesCount != null) {
      const count = data.rulesCount;
      parts.push(
        language === "en"
          ? `${count} ${count === 1 ? "rule" : "rules"}`
          : language === "zh-CN"
            ? `${count} 条规则`
            : `${count} قانون`,
      );
    }
    return parts.join(" · ");
  }
  if (type === "rulesets.updated") return "";
  if (type === "engine.telemetry_unavailable") {
    return language === "en"
      ? "Connection statuses are temporarily unknown"
      : language === "zh-CN"
        ? "连接状态暂时未知"
        : "وضعیت اتصال‌ها موقتاً نامشخص است";
  }
  if (type === "engine.telemetry_restored") {
    return language === "en"
      ? "Status and traffic collection is working again"
      : language === "zh-CN"
        ? "状态和流量收集已恢复正常"
        : "دریافت وضعیت و ترافیک دوباره فعال شد";
  }
  if (type === "token.created" || type === "token.revoked") {
    return typeof data.name === "string" && data.name ? data.name : "";
  }
  if (typeof data.connectionName === "string") return data.connectionName;
  if (data.browser || data.os) {
    const mapUa = (v: unknown) => typeof v === "string" ? (uaLabels[language][v] ?? v) : "";
    return [mapUa(data.browser), mapUa(data.os)].filter(Boolean).join(" · ");
  }
  if (type === "method.configured" || type === "method.reordered") {
    const parts: string[] = [];
    if (data.engine !== undefined && data.engine !== null && data.engine !== "") {
      parts.push(engineName(data.engine));
    }
    if (typeof data.count === "number") {
      parts.push(
        language === "en"
          ? `${data.count} ${data.count === 1 ? "method" : "methods"}`
          : language === "zh-CN"
            ? `${data.count} 种方式`
            : `${data.count} روش`,
      );
    }
    if (parts.length) return parts.join(" · ");
  }
  if (data.fromVersion != null || data.previousVersion != null || data.version != null || data.toVersion != null) {
    const from = data.fromVersion ?? data.previousVersion;
    const to = data.version ?? data.toVersion;
    if (from != null && to != null) return `${from} → ${to}`;
    if (to != null) return `${language === "en" ? "Version" : language === "zh-CN" ? "版本" : "نسخه"} ${to}`;
  }
  if (type === "sessions.revoked_others" && typeof data.revoked === "number") {
    return language === "en"
      ? `${data.revoked} ${data.revoked === 1 ? "session" : "sessions"}`
      : language === "zh-CN"
        ? `${data.revoked} 个会话`
        : `${data.revoked} نشست`;
  }
  if (typeof data.percent === "number") {
    return language === "en"
      ? `${data.percent}% used`
      : language === "zh-CN"
        ? `已使用 ${data.percent}%`
        : `${data.percent}% مصرف شده`;
  }
  if (typeof data.days === "number") {
    return language === "en"
      ? `${data.days} ${data.days === 1 ? "day" : "days"} left`
      : language === "zh-CN"
        ? `剩余 ${data.days} 天`
        : `${data.days} روز باقی‌مانده`;
  }
  if (typeof data.size === "number" || typeof data.encrypted === "boolean") {
    const encrypted = data.encrypted !== false;
    const label = encrypted
      ? (language === "fa" ? "بایگانی رمزگذاری‌شده" : language === "zh-CN" ? "加密归档" : "Encrypted archive")
      : (language === "fa" ? "بایگانی بدون رمزگذاری" : language === "zh-CN" ? "未加密归档" : "Unencrypted archive");
    const size = typeof data.size === "number"
      ? `${new Intl.NumberFormat(language === "fa" ? "fa-IR" : language).format(Math.max(1, Math.round(data.size / 1024)))} KB`
      : "";
    return [label, size].filter(Boolean).join(" · ");
  }
  if (data.rulesCount !== undefined || data.rules !== undefined) {
    return `${data.rulesCount ?? data.rules} ${language === "en" ? "rules" : language === "zh-CN" ? "条规则" : "قانون"}`;
  }
  if (typeof data.error === "string" && data.error && fallback === data.error) {
    return translateRulesetError(fallback, language);
  }
  return /[А-Яа-яЁё]/.test(fallback) ? "" : fallback;
}

function interpolate(template: string, data: Data) {
  const values: Data = {
    ...data,
    version: data.targetVersion ?? data.newVersion ?? data.version ?? "—",
    engine: engineName(data.engine),
    service: serviceName(data.service),
  };
  return template.replace(/\{([^}]+)\}/g, (match, key) => values[key] === undefined ? match : String(values[key]));
}
