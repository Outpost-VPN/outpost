import { accept, locale, resolve, type Locale } from "@outpost/shared/i18n";
import { config } from "./config";

export type TranslationParams = Record<string, string | number>;
export type LocalizedDescriptor = { key: string; params?: TranslationParams };

type Entry = Record<Locale, string>;

const catalog: Record<string, Entry> = {
  // General & HTTP request validation
  "validation.invalid": {
    ru: "Проверьте введённые данные",
    en: "Check the entered data.",
    "zh-CN": "请检查输入的数据。",
    fa: "داده‌های واردشده را بررسی کنید.",
  },
  "internal.error": {
    ru: "Внутренняя ошибка",
    en: "Internal error.",
    "zh-CN": "内部错误。",
    fa: "خطای داخلی.",
  },
  "request.too_large": {
    ru: "Запрос слишком большой",
    en: "The request is too large.",
    "zh-CN": "请求过大。",
    fa: "درخواست بیش از حد بزرگ است.",
  },
  "request.invalid_json": {
    ru: "Ожидался корректный JSON",
    en: "Valid JSON was expected.",
    "zh-CN": "需要有效的 JSON。",
    fa: "JSON معتبر مورد انتظار بود.",
  },
  "request.invalid_path": {
    ru: "Некорректный путь",
    en: "Invalid request path.",
    "zh-CN": "请求路径无效。",
    fa: "مسیر درخواست نامعتبر است.",
  },
  "request.unsupported_media_type": {
    ru: "Ожидался Content-Type: application/json",
    en: "Expected Content-Type: application/json.",
    "zh-CN": "需要 Content-Type: application/json。",
    fa: "Content-Type: application/json مورد انتظار بود.",
  },
  "request.cross_origin": {
    ru: "Запрос с другого источника отклонён",
    en: "Cross-origin request rejected.",
    "zh-CN": "跨源请求已被拒绝。",
    fa: "درخواست مبدأ متفاوت رد شد.",
  },

  // Auth, WebAuthn, sessions, invitations, API tokens
  "auth.session_expired": {
    ru: "Сессия истекла — войдите снова",
    en: "Your session has expired. Sign in again.",
    "zh-CN": "会话已过期，请重新登录。",
    fa: "نشست شما منقضی شده است. دوباره وارد شوید.",
  },
  "auth.insufficient_scope": {
    ru: "API token не имеет нужного scope",
    en: "The API token does not have the required scope.",
    "zh-CN": "API 令牌没有所需的权限范围。",
    fa: "توکن API مجوز لازم را ندارد.",
  },
  "auth.forbidden": {
    ru: "Нельзя выдать токен с правами шире собственных",
    en: "Cannot issue a token with broader scopes than your own.",
    "zh-CN": "无法签发权限范围超出自身权限的令牌。",
    fa: "نمی‌توان توکنی با مجوزهای گسترده‌تر از مجوزهای خود صادر کرد.",
  },
  "auth.owner_required": {
    ru: "Действие доступно только владельцу панели",
    en: "This action is available only to the panel owner.",
    "zh-CN": "此操作仅限面板所有者。",
    fa: "این عملیات فقط برای مالک پنل در دسترس است.",
  },
  "auth.session_required": {
    ru: "Нужна действующая сессия владельца",
    en: "A valid owner session is required.",
    "zh-CN": "需要有效的所有者会话。",
    fa: "یک نشست معتبر مالک لازم است.",
  },
  "auth.session_ended": {
    ru: "Сессия владельца завершена",
    en: "The owner session has ended.",
    "zh-CN": "所有者会话已结束。",
    fa: "نشست مالک پایان یافته است.",
  },
  "auth.current_session_missing": {
    ru: "Текущая сессия не найдена",
    en: "Current session not found.",
    "zh-CN": "未找到当前会话。",
    fa: "نشست فعلی پیدا نشد.",
  },
  "auth.session_not_found": {
    ru: "Сессия не найдена",
    en: "Session not found.",
    "zh-CN": "未找到会话。",
    fa: "نشست پیدا نشد.",
  },
  "auth.logout_for_current_session": {
    ru: "Текущую сессию нужно завершать выходом из панели",
    en: "Sign out to end your current session.",
    "zh-CN": "请通过退出登录结束当前会话。",
    fa: "برای پایان دادن به نشست فعلی از پنل خارج شوید.",
  },
  "auth.claim_invalid": {
    ru: "Продолжение первоначальной настройки недействительно или истекло",
    en: "The initial setup handoff is invalid or has expired.",
    "zh-CN": "初始设置的继续凭据无效或已过期。",
    fa: "مجوز ادامهٔ تنظیم اولیه نامعتبر یا منقضی شده است.",
  },
  "auth.recovery_invalid": {
    ru: "Ссылка восстановления недействительна или истекла",
    en: "The recovery link is invalid or has expired.",
    "zh-CN": "恢复链接无效或已过期。",
    fa: "پیوند بازیابی نامعتبر یا منقضی شده است.",
  },
  "auth.invitation_invalid": {
    ru: "Приглашение недействительно или истекло",
    en: "The invitation link is invalid or has expired.",
    "zh-CN": "邀请链接无效或已过期。",
    fa: "پیوند دعوت‌نامه نامعتبر یا منقضی شده است.",
  },
  "auth.invitation_not_found": {
    ru: "Приглашение не найдено",
    en: "Invitation not found.",
    "zh-CN": "未找到邀请。",
    fa: "دعوت‌نامه پیدا نشد.",
  },
  "auth.invitation_limit": {
    ru: "Сначала отмените неиспользуемые приглашения",
    en: "Revoke unused invitations first.",
    "zh-CN": "请先撤销未使用的邀请。",
    fa: "ابتدا دعوت‌نامه‌های استفاده‌نشده را لغو کنید.",
  },
  "auth.passkey_verification_failed": {
    ru: "Passkey не прошёл проверку",
    en: "The passkey could not be verified.",
    "zh-CN": "无法验证通行密钥。",
    fa: "کلید عبور تأیید نشد.",
  },
  "auth.passkey_confirm_failed": {
    ru: "Не удалось подтвердить passkey",
    en: "The passkey could not be confirmed.",
    "zh-CN": "无法确认通行密钥。",
    fa: "تأیید کلید عبور انجام نشد.",
  },
  "auth.passkey_not_registered": {
    ru: "Passkey не зарегистрирован",
    en: "This passkey is not registered.",
    "zh-CN": "此通行密钥未注册。",
    fa: "این کلید عبور ثبت نشده است.",
  },
  "auth.passkey_revoked": {
    ru: "Passkey больше не зарегистрирован",
    en: "This passkey is no longer registered.",
    "zh-CN": "此通行密钥已不再注册。",
    fa: "این کلید عبور دیگر ثبت نشده است.",
  },
  "auth.passkey_not_found": {
    ru: "Passkey не найден",
    en: "Passkey not found.",
    "zh-CN": "未找到通行密钥。",
    fa: "کلید عبور پیدا نشد.",
  },
  "auth.passkey_exists": {
    ru: "Этот passkey уже зарегистрирован",
    en: "This passkey is already registered.",
    "zh-CN": "此通行密钥已注册。",
    fa: "این کلید عبور از قبل ثبت شده است.",
  },
  "auth.timezone_invalid": {
    ru: "Укажите корректный часовой пояс",
    en: "Specify a valid time zone.",
    "zh-CN": "请指定有效的时区。",
    fa: "یک منطقهٔ زمانی معتبر وارد کنید.",
  },
  "auth.last_passkey": {
    ru: "Нельзя удалить единственный passkey владельца",
    en: "Cannot remove the owner's only passkey.",
    "zh-CN": "无法删除所有者的唯一通行密钥。",
    fa: "نمی‌توان تنها کلید عبور مالک را حذف کرد.",
  },
  "auth.challenge_invalid": {
    ru: "WebAuthn challenge недействителен или истёк",
    en: "The WebAuthn challenge is invalid or has expired.",
    "zh-CN": "WebAuthn 质询无效或已过期。",
    fa: "چالش WebAuthn نامعتبر یا منقضی شده است.",
  },
  "auth.too_many_challenges": {
    ru: "Слишком много незавершённых запросов входа, попробуйте позже",
    en: "Too many pending sign-in requests. Try again later.",
    "zh-CN": "未完成的登录请求过多，请稍后再试。",
    fa: "تعداد درخواست‌های ناتمام ورود بیش از حد است؛ کمی بعد تلاش کنید.",
  },
  "auth.token_name_invalid": {
    ru: "Укажите имя токена до 80 символов",
    en: "Enter a token name up to 80 characters.",
    "zh-CN": "请输入不超过 80 个字符的令牌名称。",
    fa: "نام توکن را حداکثر تا ۸۰ نویسه وارد کنید.",
  },
  "auth.token_scope_invalid": {
    ru: "Запрошен недопустимый scope",
    en: "An invalid API scope was requested.",
    "zh-CN": "请求了无效的权限范围。",
    fa: "مجوز درخواستی نامعتبر است.",
  },
  "auth.token_not_found": {
    ru: "API-токен не найден",
    en: "API token not found.",
    "zh-CN": "未找到 API 令牌。",
    fa: "توکن API پیدا نشد.",
  },
  "owner.not_initialized": {
    ru: "Владелец ещё не создан",
    en: "The owner has not been created yet.",
    "zh-CN": "尚未创建所有者。",
    fa: "مالک هنوز ایجاد نشده است.",
  },
  "owner.timezone_required": {
    ru: "Укажите часовой пояс владельца",
    en: "Specify the owner's time zone.",
    "zh-CN": "请指定所有者时区。",
    fa: "منطقهٔ زمانی مالک را مشخص کنید.",
  },

  // Initial setup & backup restore
  "setup.domain_required": {
    ru: "Сначала подключите постоянный домен",
    en: "Connect a permanent domain first.",
    "zh-CN": "请先连接永久域名。",
    fa: "ابتدا یک دامنهٔ دائمی متصل کنید.",
  },
  "setup.onboarding_required": {
    ru: "Сначала завершите первоначальную настройку",
    en: "Complete initial setup first.",
    "zh-CN": "请先完成初始设置。",
    fa: "ابتدا راه‌اندازی اولیه را تکمیل کنید.",
  },
  "setup.already_completed": {
    ru: "Первоначальная настройка домена уже завершена",
    en: "Initial domain setup has already been completed.",
    "zh-CN": "初始域名设置已完成。",
    fa: "راه‌اندازی اولیهٔ دامنه قبلاً تکمیل شده است.",
  },
  "setup.in_progress": {
    ru: "Первоначальная настройка уже выполняется",
    en: "Initial setup is already in progress.",
    "zh-CN": "初始设置已在进行中。",
    fa: "تنظیم اولیه هم‌اکنون در حال انجام است.",
  },
  "setup.dns_not_found": {
    ru: "DNS-запись пока не найдена — проверьте адрес и попробуйте ещё раз",
    en: "The DNS record was not found yet. Check the address and try again.",
    "zh-CN": "尚未找到 DNS 记录。请检查地址后重试。",
    fa: "رکورد DNS هنوز پیدا نشد. آدرس را بررسی و دوباره تلاش کنید.",
  },
  "setup.dns_ip_mismatch": {
    ru: "Домен пока не указывает на этот сервер ({ip})",
    en: "The domain does not point to this server ({ip}) yet.",
    "zh-CN": "域名尚未指向此服务器（{ip}）。",
    fa: "دامنه هنوز به این سرور ({ip}) اشاره نمی‌کند.",
  },
  "setup.finalize_failed": {
    ru: "DNS-запись подтверждена, но сервер не смог завершить настройку домена — попробуйте ещё раз",
    en: "DNS was verified, but the server could not finish domain setup. Try again.",
    "zh-CN": "DNS 已验证，但服务器无法完成域名设置。请重试。",
    fa: "DNS تأیید شد، اما سرور نتوانست تنظیم دامنه را کامل کند. دوباره تلاش کنید.",
  },
  "restore.owner_exists": {
    ru: "Владелец уже создан — восстановление доступно только на чистой установке",
    en: "The owner already exists. Restore is available only on a clean installation.",
    "zh-CN": "所有者已存在；仅全新安装可执行恢复。",
    fa: "مالک از قبل وجود دارد؛ بازیابی فقط در نصب تمیز در دسترس است.",
  },
  "restore.in_progress": {
    ru: "Восстановление уже выполняется",
    en: "A restore is already in progress.",
    "zh-CN": "恢复已在进行中。",
    fa: "بازیابی دیگری در حال انجام است.",
  },
  "restore.too_large": {
    ru: "Резервная копия слишком большая",
    en: "The backup is too large.",
    "zh-CN": "备份文件过大。",
    fa: "فایل پشتیبان بیش از حد بزرگ است.",
  },
  "restore.unreadable": {
    ru: "Не удалось прочитать резервную копию",
    en: "The backup could not be read.",
    "zh-CN": "无法读取备份文件。",
    fa: "خواندن فایل پشتیبان ممکن نشد.",
  },
  "restore.file_required": {
    ru: "Выберите резервную копию Outpost",
    en: "Choose an Outpost backup.",
    "zh-CN": "请选择 Outpost 备份。",
    fa: "یک فایل پشتیبان Outpost انتخاب کنید.",
  },
  "restore.format_invalid": {
    ru: "Выберите файл Outpost в формате .age или .tar",
    en: "Choose an Outpost .age or .tar file.",
    "zh-CN": "请选择 Outpost 的 .age 或 .tar 文件。",
    fa: "یک فایل Outpost با قالب .age یا .tar انتخاب کنید.",
  },
  "restore.password_required": {
    ru: "Введите пароль резервной копии",
    en: "Enter the backup password.",
    "zh-CN": "请输入备份密码。",
    fa: "رمز پشتیبان را وارد کنید.",
  },
  "restore.validation_failed": {
    ru: "Резервная копия не прошла проверку — проверьте файл, домен и пароль",
    en: "The backup did not pass validation. Check the file, domain, and password.",
    "zh-CN": "备份未通过验证。请检查文件、域名和密码。",
    fa: "پشتیبان تأیید نشد؛ فایل، دامنه و رمز را بررسی کنید.",
  },
  "backup.not_found": {
    ru: "Резервная копия не найдена",
    en: "Backup not found.",
    "zh-CN": "未找到备份。",
    fa: "نسخهٔ پشتیبان پیدا نشد.",
  },

  // Connections & subscriptions
  "connection.not_found": {
    ru: "Подключение не найдено",
    en: "Connection not found.",
    "zh-CN": "未找到连接。",
    fa: "اتصال پیدا نشد.",
  },
  "connection.invalid_id": {
    ru: "Некорректный ID подключения",
    en: "Invalid connection ID.",
    "zh-CN": "连接 ID 无效。",
    fa: "شناسهٔ اتصال نامعتبر است.",
  },
  "connection.cannot_activate": {
    ru: "Подключение нельзя активировать в текущем состоянии",
    en: "The connection cannot be activated in its current state.",
    "zh-CN": "当前状态下无法激活连接。",
    fa: "اتصال در وضعیت فعلی قابل فعال‌سازی نیست.",
  },
  "connection.cannot_rotate": {
    ru: "Подключение пока нельзя перевыпустить",
    en: "The connection cannot be rotated right now.",
    "zh-CN": "当前无法轮换该连接。",
    fa: "در حال حاضر امکان تعویض اطلاعات این اتصال وجود ندارد.",
  },
  "connection.cannot_suspend": {
    ru: "Подключение пока нельзя приостановить",
    en: "The connection cannot be suspended right now.",
    "zh-CN": "当前无法暂停该连接。",
    fa: "در حال حاضر امکان تعلیق این اتصال وجود ندارد.",
  },
  "connection.cannot_resume": {
    ru: "Подключение пока нельзя возобновить",
    en: "The connection cannot be resumed right now.",
    "zh-CN": "当前无法恢复该连接。",
    fa: "در حال حاضر امکان ازسرگیری این اتصال وجود ندارد.",
  },
  "connection.no_pending_job": {
    ru: "Для подключения нет незавершённой задачи",
    en: "There is no pending synchronization task for this connection.",
    "zh-CN": "此连接没有未完成的同步任务。",
    fa: "هیچ وظیفهٔ ناتمامی برای این اتصال وجود ندارد.",
  },
  "connection.credentials_unavailable": {
    ru: "Credentials подключения недоступны",
    en: "Connection credentials are unavailable.",
    "zh-CN": "连接凭据不可用。",
    fa: "اطلاعات دسترسی اتصال در دسترس نیست.",
  },
  "subscription.not_found": {
    ru: "Ссылка не найдена или отозвана",
    en: "The link was not found or has been revoked.",
    "zh-CN": "链接不存在或已撤销。",
    fa: "پیوند پیدا نشد یا لغو شده است.",
  },
  "subscription.format_unsupported": {
    ru: "Формат подписки не поддерживается",
    en: "This subscription format is not supported.",
    "zh-CN": "不支持此订阅格式。",
    fa: "این قالب اشتراک پشتیبانی نمی‌شود.",
  },
  "subscription.app_not_found": {
    ru: "Приложение не найдено",
    en: "Application not found.",
    "zh-CN": "未找到应用。",
    fa: "برنامه پیدا نشد.",
  },
  "subscription.profile_not_found": {
    ru: "Профиль не найден",
    en: "Profile not found.",
    "zh-CN": "未找到配置。",
    fa: "پروفایل پیدا نشد.",
  },
  "subscription.qr_not_found": {
    ru: "QR-код не найден",
    en: "QR code not found.",
    "zh-CN": "未找到二维码。",
    fa: "کد QR پیدا نشد.",
  },

  // Connection methods & engines
  "method.reserved_name": {
    ru: "Это название зарезервировано для правил маршрутизации клиента",
    en: "This name is reserved by client routing policies",
    "zh-CN": "此名称已为客户端路由策略保留",
    fa: "این نام برای سیاست‌های مسیریابی کلاینت رزرو شده است",
  },
  "method.invalid": {
    ru: "Проверьте настройки способа подключения",
    en: "Invalid connection method",
    "zh-CN": "请检查连接方式的设置",
    fa: "تنظیمات روش اتصال را بررسی کنید",
  },
  "method.not_found": {
    ru: "Способ подключения не найден",
    en: "Connection method not found",
    "zh-CN": "未找到连接方式",
    fa: "روش اتصال پیدا نشد",
  },
  "method.identity_locked": {
    ru: "Для другого ядра или протокола создайте новый способ подключения",
    en: "Create a new method to change its engine or protocol",
    "zh-CN": "如需更改核心或协议，请创建新的连接方式",
    fa: "برای تغییر موتور یا پروتکل، روش اتصال جدیدی بسازید",
  },
  "method.invalid_order": {
    ru: "Укажите каждый способ подключения ровно один раз",
    en: "Specify every connection method exactly once",
    "zh-CN": "请将每种连接方式列出一次",
    fa: "هر روش اتصال را دقیقاً یک بار مشخص کنید",
  },
  "method.engine_missing": {
    ru: "Сначала установите выбранное ядро",
    en: "Install the selected engine first",
    "zh-CN": "请先安装所选核心",
    fa: "ابتدا موتور انتخابی را نصب کنید",
  },
  "method.unsupported": {
    ru: "Это ядро не поддерживает выбранный серверный протокол",
    en: "Unsupported server protocol for this engine",
    "zh-CN": "此核心不支持所选服务端协议",
    fa: "این موتور از پروتکل سرور انتخابی پشتیبانی نمی‌کند",
  },
  "method.duplicate_name": {
    ru: "Выберите уникальное название способа подключения",
    en: "Choose a unique connection method name",
    "zh-CN": "请使用唯一的连接方式名称",
    fa: "نامی یکتا برای روش اتصال انتخاب کنید",
  },
  "method.duplicate_listener": {
    ru: "Этот способ для выбранного ядра уже настроен",
    en: "This managed listener already exists",
    "zh-CN": "所选核心的此受管监听器已存在",
    fa: "این شنونده برای موتور انتخابی از قبل تنظیم شده است",
  },
  "method.managed_edge": {
    ru: "Порт и путь этого способа управляются общим HTTPS-входом сервера",
    en: "This listener uses the managed HTTPS edge address and path",
    "zh-CN": "此监听器的端口和路径由共享 HTTPS 入口管理",
    fa: "درگاه و مسیر این شنونده توسط ورودی مشترک HTTPS مدیریت می‌شود",
  },
  "method.invalid_port": {
    ru: "Выберите публичный порт от 1024 до 65535",
    en: "Use an unprivileged public port (1024–65535)",
    "zh-CN": "请选择 1024–65535 范围内的公网端口",
    fa: "یک درگاه عمومی از ۱۰۲۴ تا ۶۵۵۳۵ انتخاب کنید",
  },
  "method.reserved_port": {
    ru: "Этот порт зарезервирован для существующей службы",
    en: "Port is reserved for an existing service",
    "zh-CN": "此端口已为现有服务保留",
    fa: "این درگاه برای سرویس موجود رزرو شده است",
  },
  "method.invalid_xhttp_path": {
    ru: "Некорректный путь XHTTP",
    en: "Invalid XHTTP path",
    "zh-CN": "XHTTP 路径无效",
    fa: "مسیر XHTTP نامعتبر است",
  },
  "method.invalid_grpc_path": {
    ru: "Некорректное имя сервиса gRPC",
    en: "Invalid gRPC service name",
    "zh-CN": "gRPC 服务名称无效",
    fa: "نام سرویس gRPC نامعتبر است",
  },
  "method.unused_path": {
    ru: "Для этого протокола путь не используется",
    en: "This protocol has no transport path",
    "zh-CN": "此协议不使用传输路径",
    fa: "این پروتکل مسیر انتقال ندارد",
  },
  "method.unused_option": {
    ru: "Выбранный параметр не поддерживается этим способом подключения",
    en: "The selected option is not supported by this connection method",
    "zh-CN": "此连接方式不支持所选选项",
    fa: "گزینهٔ انتخاب‌شده در این روش اتصال پشتیبانی نمی‌شود",
  },
  "method.invalid_masquerade": {
    ru: "Укажите публичный HTTPS-адрес маскировки без учётных данных",
    en: "Enter a public HTTPS masquerade URL without credentials",
    "zh-CN": "请输入不含凭据的公网 HTTPS 伪装地址",
    fa: "یک نشانی عمومی HTTPS بدون اطلاعات کاربری برای پوشش وارد کنید",
  },
  "method.invalid_hop_ports": {
    ru: "Укажите диапазон портов от 1024 до 65535 (шириной до 10 000)",
    en: "Specify a port range between 1024 and 65535 (up to 10,000 ports)",
    "zh-CN": "请指定 1024–65535 范围内的端口段（最多 10,000 个端口）",
    fa: "بازهٔ درگاه را بین ۱۰۲۴ تا ۶۵۵۳۵ (حداکثر ۱۰٬۰۰۰ درگاه) وارد کنید",
  },
  "method.invalid_hop_interval": {
    ru: "Минимальный интервал смены портов не может превышать максимальный",
    en: "Minimum hop interval cannot exceed the maximum interval",
    "zh-CN": "最小端口跳跃间隔不能大于最大间隔",
    fa: "حداقل بازهٔ جابه‌جایی درگاه نمی‌تواند از حداکثر آن بیشتر باشد",
  },
  "method.invalid_wrapper_dest": {
    ru: "Укажите домен для TLS-обёртки, например example.com",
    en: "Enter a destination domain for the TLS wrapper, such as example.com",
    "zh-CN": "请输入 TLS 包装器的目标域名，例如 example.com",
    fa: "یک دامنهٔ مقصد برای پوشش TLS وارد کنید، مانند example.com",
  },
  "method.port_conflict": {
    ru: "Другой способ подключения уже использует этот порт и транспорт",
    en: "Another connection method already uses this port and network",
    "zh-CN": "其他连接方式已使用此端口和网络传输",
    fa: "روش اتصال دیگری از این درگاه و انتقال استفاده می‌کند",
  },
  "method.no_compatible_methods": {
    ru: "Нет включённых способов, совместимых с этим клиентским профилем",
    en: "No enabled connection methods are compatible with this client profile",
    "zh-CN": "没有已启用且与此客户端配置兼容的连接方式",
    fa: "هیچ روش فعال و سازگاری با این پروفایل کلاینت وجود ندارد",
  },
  "method.profile_mismatch": {
    ru: "Клиентский профиль не соответствует формату подписки",
    en: "Client profile does not match the subscription format",
    "zh-CN": "客户端配置与订阅格式不匹配",
    fa: "پروفایل کلاینت با قالب اشتراک مطابقت ندارد",
  },
  "method.rollback_failed": {
    ru: "Не удалось откатить конфигурацию после ошибки",
    en: "Failed to roll back the configuration after an error.",
    "zh-CN": "发生错误后无法回滚配置。",
    fa: "بازگردانی پیکربندی پس از خطا ممکن نشد.",
  },
  "engine.not_found": {
    ru: "Движок не найден",
    en: "Engine not found.",
    "zh-CN": "未找到引擎。",
    fa: "موتور پیدا نشد.",
  },
  "engine.unknown": {
    ru: "Неизвестный движок",
    en: "Unknown engine.",
    "zh-CN": "未知引擎。",
    fa: "موتور ناشناخته.",
  },
  "engine.install_first": {
    ru: "Сначала установите движок",
    en: "Install the engine first",
    "zh-CN": "请先安装引擎",
    fa: "ابتدا موتور را نصب کنید",
  },
  "engine.candidate_changed": {
    ru: "Версия не совпадает с доступным обновлением",
    en: "Version does not match the available engine update",
    "zh-CN": "版本与可用引擎更新不匹配",
    fa: "نسخه با به‌روزرسانی موجود موتور مطابقت ندارد",
  },
  "engine.already_installed": {
    ru: "Эта версия уже установлена",
    en: "This engine version is already installed.",
    "zh-CN": "此引擎版本已安装。",
    fa: "این نسخهٔ موتور از قبل نصب شده است.",
  },
  "engine.downgrade": {
    ru: "Можно установить только более новую версию движка",
    en: "Only a newer engine version can be installed",
    "zh-CN": "只能安装更新的引擎版本",
    fa: "فقط نسخه جدیدتر موتور قابل نصب است",
  },
  "engine.version_invalid": {
    ru: "Некорректная версия движка",
    en: "Invalid engine version.",
    "zh-CN": "引擎版本无效。",
    fa: "نسخهٔ موتور نامعتبر است.",
  },
  "engine.checksum_invalid": {
    ru: "Некорректная контрольная сумма",
    en: "Invalid SHA-256 checksum.",
    "zh-CN": "SHA-256 校验和无效。",
    fa: "مقدار کنترلی SHA-256 نامعتبر است.",
  },
  "engine.template_invalid": {
    ru: "Шаблон конфигурации пуст или слишком велик",
    en: "The configuration template is empty or too large.",
    "zh-CN": "配置模板为空或过大。",
    fa: "قالب پیکربندی خالی یا بیش از حد بزرگ است.",
  },
  "engine.config_validation_failed": {
    ru: "Конфигурация не прошла проверку",
    en: "Configuration validation failed.",
    "zh-CN": "配置未通过验证。",
    fa: "پیکربندی تأیید نشد.",
  },
  "engine.revision_not_found": {
    ru: "Ревизия конфигурации не найдена",
    en: "Configuration revision not found.",
    "zh-CN": "未找到配置修订版。",
    fa: "نسخهٔ پیکربندی پیدا نشد.",
  },
  "engine.preset_conflict": {
    ru: "Ревизию нельзя безопасно совместить с текущим системным пресетом",
    en: "This revision conflicts with the current system preset.",
    "zh-CN": "此修订版无法与当前系统预设安全合并。",
    fa: "این نسخه با پیش‌تنظیم سیستمی فعلی تداخل دارد.",
  },

  // Routing & rulesets
  "route.catch_all_exists": {
    ru: "Последнее правило уже существует",
    en: "The final catch-all rule already exists.",
    "zh-CN": "最终的全匹配规则已存在。",
    fa: "قانون نهایی برای همهٔ موارد از قبل وجود دارد.",
  },
  "route.duplicate": {
    ru: "Правило с таким условием уже существует",
    en: "A rule with this condition already exists.",
    "zh-CN": "具有此条件的规则已存在。",
    fa: "قانونی با این شرط از قبل وجود دارد.",
  },
  "route.limit_exceeded": {
    ru: "Достигнут лимит количества локальных правил маршрутизации",
    en: "The maximum number of local route rules has been reached.",
    "zh-CN": "已达到本地路由规则数量上限。",
    fa: "حداکثر تعداد قوانین محلی مسیریابی پر شده است.",
  },
  "route.system_update_forbidden": {
    ru: "Защищённое системное правило нельзя менять",
    en: "This protected system rule cannot be changed.",
    "zh-CN": "无法修改此受保护的系统规则。",
    fa: "این قانون محافظت‌شدهٔ سیستم قابل تغییر نیست.",
  },
  "route.system_delete_forbidden": {
    ru: "Защищённое системное правило нельзя удалить",
    en: "This protected system rule cannot be deleted.",
    "zh-CN": "无法删除此受保护的系统规则。",
    fa: "این قانون محافظت‌شدهٔ سیستم قابل حذف نیست.",
  },
  "route.order_incomplete": {
    ru: "Список правил для сортировки неполон",
    en: "The rule order is incomplete.",
    "zh-CN": "规则排序列表不完整。",
    fa: "فهرست ترتیب قوانین ناقص است.",
  },
  "route.catch_all_last": {
    ru: "Правило «всё остальное» должно быть последним",
    en: "The catch-all rule must remain last.",
    "zh-CN": "全匹配规则必须保持在最后。",
    fa: "قانون همهٔ موارد باید در انتها بماند.",
  },
  "route.local_first": {
    ru: "Правило «локальная сеть» должно быть первым",
    en: "The local network rule must remain first.",
    "zh-CN": "本地网络规则必须保持在最前。",
    fa: "قانون شبکهٔ محلی باید در ابتدا بماند.",
  },
  "route.empty": {
    ru: "Нельзя опубликовать пустой набор маршрутов",
    en: "An empty route set cannot be published.",
    "zh-CN": "无法发布空的路由规则集。",
    fa: "مجموعهٔ خالی قوانین مسیریابی قابل انتشار نیست.",
  },
  "route.not_published": {
    ru: "Пока нет опубликованных правил",
    en: "No route rules have been published yet.",
    "zh-CN": "尚未发布路由规则。",
    fa: "هنوز هیچ قانون مسیریابی منتشر نشده است.",
  },
  "route.revision_not_found": {
    ru: "Ревизия маршрутов не найдена",
    en: "Route revision not found.",
    "zh-CN": "未找到路由修订版本。",
    fa: "نسخهٔ قوانین مسیریابی پیدا نشد.",
  },
  "route.not_found": {
    ru: "Правило не найдено",
    en: "Route rule not found.",
    "zh-CN": "未找到路由规则。",
    fa: "قانون مسیریابی پیدا نشد.",
  },
  "route.cidr_invalid": {
    ru: "Укажите IP-адрес или CIDR, например 192.0.2.1 или 2001:db8::/32",
    en: "Enter an IP address or CIDR such as 192.0.2.1 or 2001:db8::/32.",
    "zh-CN": "请输入 IP 地址或 CIDR，例如 192.0.2.1 或 2001:db8::/32。",
    fa: "یک نشانی IP یا CIDR مانند 192.0.2.1 یا 2001:db8::/32 وارد کنید.",
  },
  "route.domain_invalid": {
    ru: "Укажите полный домен, например example.com",
    en: "Enter a complete domain such as example.com.",
    "zh-CN": "请输入完整域名，例如 example.com。",
    fa: "یک دامنهٔ کامل مانند example.com وارد کنید.",
  },
  "route.suffix_invalid": {
    ru: "Укажите доменный суффикс, например example.com или ru",
    en: "Enter a domain suffix such as example.com or ru.",
    "zh-CN": "请输入域名后缀，例如 example.com 或 ru。",
    fa: "یک پسوند دامنه مانند example.com یا ru وارد کنید.",
  },
  "route.geo_invalid": {
    ru: "Укажите код GeoSite/GeoIP без префикса, например google или ru",
    en: "Enter a GeoSite/GeoIP code without a prefix, such as google or ru.",
    "zh-CN": "请输入不带前缀的 GeoSite/GeoIP 代码，例如 google 或 ru。",
    fa: "کد GeoSite/GeoIP را بدون پیشوند وارد کنید، مانند google یا ru.",
  },
  "route.subscription_url_invalid": {
    ru: "Укажите HTTPS-адрес подписки на правила",
    en: "Enter an HTTPS route subscription URL.",
    "zh-CN": "请输入 HTTPS 路由订阅地址。",
    fa: "یک نشانی HTTPS برای اشتراک قوانین وارد کنید.",
  },
  "ruleset.geosite_unprepared": {
    ru: "GeoSite-категория {code} не подготовлена на сервере",
    en: "GeoSite category {code} is not prepared on the server.",
    "zh-CN": "服务器上未准备好 GeoSite 分类 {code}。",
    fa: "دسته‌بندی GeoSite با کد {code} روی سرور آماده نشده است.",
  },
  "ruleset.not_ready": {
    ru: "GeoIP/Geosite-наборы ещё не готовы",
    en: "GeoIP/GeoSite datasets are not ready yet.",
    "zh-CN": "GeoIP/GeoSite 数据集尚未就绪。",
    fa: "مجموعه‌های GeoIP/GeoSite هنوز آماده نیستند.",
  },
  "ruleset.not_found": {
    ru: "Набор правил не найден",
    en: "Ruleset not found.",
    "zh-CN": "未找到规则集。",
    fa: "مجموعهٔ قوانین پیدا نشد.",
  },
  "ruleset.codes_missing": {
    ru: "В текущем наборе нет указанных GeoIP/Geosite-кодов",
    en: "The specified GeoIP/GeoSite codes do not exist in the current dataset.",
    "zh-CN": "当前数据集中不存在指定的 GeoIP/GeoSite 代码。",
    fa: "کدهای GeoIP/GeoSite مشخص‌شده در مجموعهٔ فعلی وجود ندارند.",
  },
  "ruleset.published_codes_missing": {
    ru: "Новый набор не содержит кодов опубликованных маршрутов",
    en: "The new dataset does not contain codes used by published routes.",
    "zh-CN": "新数据集不包含已发布路由使用的代码。",
    fa: "مجموعهٔ جدید شامل کدهای استفاده‌شده در قوانین منتشرشده نیست.",
  },
  "ruleset.corrupted": {
    ru: "GeoSite-база на сервере повреждена или отсутствует",
    en: "The GeoSite database on the server is missing or corrupted.",
    "zh-CN": "服务器上的 GeoSite 数据库缺失或已损坏。",
    fa: "پایگاه دادهٔ GeoSite روی سرور وجود ندارد یا آسیب دیده است.",
  },
  "ruleset.geosite_empty": {
    ru: "GeoSite-категория {code} не содержит правил",
    en: "GeoSite category {code} contains no rules.",
    "zh-CN": "GeoSite 分类 {code} 不包含任何规则。",
    fa: "دسته‌بندی GeoSite با کد {code} هیچ قانونی ندارد.",
  },
  "ruleset.code_invalid": {
    ru: "Некорректный GeoIP/Geosite-код",
    en: "Invalid GeoIP/GeoSite code.",
    "zh-CN": "GeoIP/GeoSite 代码无效。",
    fa: "کد GeoIP/GeoSite نامعتبر است.",
  },

  // Operations, updates & maintenance
  "operation.not_found": {
    ru: "Операция не найдена",
    en: "Operation not found",
    "zh-CN": "未找到操作",
    fa: "عملیات پیدا نشد",
  },
  "operation.not_allowed": {
    ru: "Операция не разрешена",
    en: "This operation is not allowed.",
    "zh-CN": "不允许执行此操作。",
    fa: "این عملیات مجاز نیست.",
  },
  "operation.confirmation_invalid": {
    ru: "Подтверждение недействительно, истекло или не соответствует операции",
    en: "The confirmation is invalid, expired, or does not match the operation.",
    "zh-CN": "确认凭据无效、已过期或与操作不匹配。",
    fa: "تأییدیه نامعتبر یا منقضی است یا با عملیات مطابقت ندارد.",
  },
  "operation.cancel_diagnostic_only": {
    ru: "Отменить можно только диагностическую операцию",
    en: "Only diagnostics can be cancelled",
    "zh-CN": "仅可取消诊断操作",
    fa: "فقط عملیات تشخیص قابل لغو است",
  },
  "operation.service_restart_forbidden": {
    ru: "Эту службу нельзя перезапустить",
    en: "This service cannot be restarted.",
    "zh-CN": "无法重启此服务。",
    fa: "امکان راه‌اندازی مجدد این سرویس وجود ندارد.",
  },
  "operation.service_toggle_forbidden": {
    ru: "Эту службу нельзя запускать или останавливать",
    en: "This service cannot be started or stopped.",
    "zh-CN": "无法启动或停止此服务。",
    fa: "امکان شروع یا توقف این سرویس وجود ندارد.",
  },
  "operation.backup_password_length": {
    ru: "Пароль должен содержать от 12 до 200 символов",
    en: "The password must contain 12 to 200 characters.",
    "zh-CN": "密码长度必须为 12 至 200 个字符。",
    fa: "گذرواژه باید بین ۱۲ تا ۲۰۰ نویسه باشد.",
  },
  "operation.backup_path_invalid": {
    ru: "Некорректный путь резервной копии",
    en: "Invalid backup output path.",
    "zh-CN": "备份输出路径无效。",
    fa: "مسیر فایل پشتیبان نامعتبر است.",
  },
  "update.not_found": {
    ru: "Новая версия Outpost не найдена",
    en: "No newer Outpost version was found.",
    "zh-CN": "未找到更新的 Outpost 版本。",
    fa: "نسخهٔ جدیدتری از Outpost پیدا نشد.",
  },
  "update.stale_metadata": {
    ru: "Данные обновления устарели — проверьте версии заново",
    en: "Update metadata is out of date. Check for updates again.",
    "zh-CN": "更新信息已过期，请重新检查版本。",
    fa: "اطلاعات به‌روزرسانی قدیمی شده است؛ دوباره بررسی کنید.",
  },
  "update.prepare_failed": {
    ru: "Не удалось подготовить обновление: {reason}",
    en: "Could not prepare the update: {reason}",
    "zh-CN": "无法准备更新：{reason}",
    fa: "آماده‌سازی به‌روزرسانی ممکن نشد: {reason}",
  },
  "update.check_failed": {
    ru: "Не удалось проверить обновления",
    en: "Could not check for updates.",
    "zh-CN": "无法检查更新。",
    fa: "بررسی به‌روزرسانی‌ها ممکن نشد.",
  },
  "update.version_invalid": {
    ru: "Некорректная версия Outpost",
    en: "Invalid Outpost version.",
    "zh-CN": "Outpost 版本无效。",
    fa: "نسخهٔ Outpost نامعتبر است.",
  },
  "update.downgrade": {
    ru: "Можно установить только более новую версию Outpost",
    en: "Only a newer Outpost version can be installed.",
    "zh-CN": "只能安装更新的 Outpost 版本。",
    fa: "فقط نسخهٔ جدیدتر Outpost قابل نصب است.",
  },
  "update.archive_path_invalid": {
    ru: "Некорректный путь release archive",
    en: "Invalid release archive path.",
    "zh-CN": "发布归档路径无效。",
    fa: "مسیر آرشیو انتشار نامعتبر است.",
  },
  "update.signature_mismatch": {
    ru: "Подпись должна соответствовать release archive",
    en: "The signature path must match the release archive.",
    "zh-CN": "签名文件必须与发布归档对应。",
    fa: "امضا باید با آرشیو انتشار مطابقت داشته باشد.",
  },
  "update.not_ready": {
    ru: "Обновление ещё не подготовлено — сначала загрузите и проверьте релиз",
    en: "The update is not prepared yet. Download and verify the release first.",
    "zh-CN": "更新尚未准备就绪，请先下载并验证发布包。",
    fa: "به‌روزرسانی هنوز آماده نشده است؛ ابتدا نسخه را دریافت و بررسی کنید.",
  },
  "update.applying": {
    ru: "Обновление Outpost уже устанавливается",
    en: "An Outpost update is already being installed.",
    "zh-CN": "Outpost 更新正在安装中。",
    fa: "به‌روزرسانی Outpost هم‌اکنون در حال نصب است.",
  },
  "update.failed": {
    ru: "Не удалось установить обновление",
    en: "Could not install the update.",
    "zh-CN": "无法安装更新。",
    fa: "نصب به‌روزرسانی انجام نشد.",
  },

  // Traffic & network diagnostics
  "traffic.invalid_range": {
    ru: "Некорректный временной интервал трафика",
    en: "Invalid traffic time range",
    "zh-CN": "流量时间范围无效",
    fa: "بازهٔ زمانی ترافیک نامعتبر است",
  },
  "traffic.max_points_exceeded": {
    ru: "Серия трафика превышает maxPoints — используйте автоматическое разрешение",
    en: "Traffic series exceeds maxPoints; use auto resolution",
    "zh-CN": "流量序列超出 maxPoints，请使用自动分辨率",
    fa: "تعداد نقاط ترافیک بیش از maxPoints است؛ از تفکیک خودکار استفاده کنید",
  },
  "diagnostic.already_running": {
    ru: "Диагностика уже выполняется — дождитесь завершения или отмените её",
    en: "A diagnostic is already running; read or cancel it first",
    "zh-CN": "已有诊断正在运行，请先查看或取消",
    fa: "یک بررسی در حال اجرا است؛ ابتدا آن را بخوانید یا لغو کنید",
  },
  "diagnostic.invalid_target": {
    ru: "Поддерживаются только HTTP(S)-адреса без учётных данных и фрагмента",
    en: "Only HTTP(S) targets without credentials or fragment are supported",
    "zh-CN": "仅支持不含凭据和片段的 HTTP(S) 目标地址",
    fa: "فقط نشانی‌های HTTP(S) بدون اطلاعات کاربری و fragment پشتیبانی می‌شوند",
  },
  "diagnostic.connection_inactive": {
    ru: "Подключение для диагностики должно быть активно",
    en: "The diagnostic connection must be active",
    "zh-CN": "用于诊断的连接必须处于活动状态",
    fa: "اتصال انتخاب‌شده برای بررسی باید فعال باشد",
  },
  "diagnostic.incompatible_methods": {
    ru: "Выберите включённые установленные способы, совместимые с этой проверкой",
    en: "Select enabled, installed methods compatible with this diagnostic",
    "zh-CN": "请选择已启用、已安装且与此诊断兼容的连接方式",
    fa: "روش‌های فعال و نصب‌شدهٔ سازگار با این بررسی را انتخاب کنید",
  },
  "diagnostic.duplicate_methods": {
    ru: "Способы подключения в диагностике не должны повторяться",
    en: "Duplicate diagnostic methods",
    "zh-CN": "诊断中的连接方式不能重复",
    fa: "روش‌های اتصال در بررسی تکراری هستند",
  },
  "diagnostic.not_found": {
    ru: "Диагностика не найдена",
    en: "Diagnostic not found",
    "zh-CN": "未找到诊断记录",
    fa: "بررسی پیدا نشد",
  },
  "diagnostic.not_claimable": {
    ru: "Клиентская диагностика недоступна для запуска",
    en: "Client diagnostic is not claimable",
    "zh-CN": "客户端诊断当前无法认领",
    fa: "بررسی کلاینت قابل دریافت نیست",
  },
  "diagnostic.report_rejected": {
    ru: "Отчёт клиентской диагностики отклонён",
    en: "Client diagnostic report rejected",
    "zh-CN": "客户端诊断报告被拒绝",
    fa: "گزارش بررسی کلاینت رد شد",
  },
  "diagnostic.invalid_interval": {
    ru: "Некорректный интервал выполнения диагностики",
    en: "Invalid runner interval",
    "zh-CN": "诊断执行时间间隔无效",
    fa: "بازهٔ زمانی اجرای بررسی نامعتبر است",
  },
  "diagnostic.unexpected_method": {
    ru: "Отчёт содержит неожиданный способ подключения",
    en: "Unexpected diagnostic method",
    "zh-CN": "报告中包含未预期的连接方式",
    fa: "گزارش شامل روش اتصال غیرمنتظره است",
  },
  "diagnostic.incomplete_report": {
    ru: "Отчёт диагностики неполон",
    en: "Incomplete diagnostic report",
    "zh-CN": "诊断报告不完整",
    fa: "گزارش بررسی ناقص است",
  },
  "diagnostic.byte_limit_exceeded": {
    ru: "Превышен лимит переданных данных диагностики",
    en: "Transfer exceeded the diagnostic byte limit",
    "zh-CN": "传输量超出诊断字节限制",
    fa: "حجم انتقال از سقف مجاز بررسی فراتر رفت",
  },
  "diagnostic.connection_no_longer_active": {
    ru: "Подключение больше не активно",
    en: "Connection is no longer active",
    "zh-CN": "连接已不再活动",
    fa: "اتصال دیگر فعال نیست",
  },
  "diagnostic.method_changed": {
    ru: "Способ подключения изменился — запустите новую проверку",
    en: "Diagnostic method changed; start a new test",
    "zh-CN": "连接方式已变更，请重新启动测试",
    fa: "روش اتصال تغییر کرده است؛ بررسی جدیدی آغاز کنید",
  },
  "diagnostic.invalid_report_token": {
    ru: "Некорректный токен отчёта диагностики",
    en: "Invalid report token",
    "zh-CN": "诊断报告令牌无效",
    fa: "توکن گزارش بررسی نامعتبر است",
  },
  "diagnostic.invalid_completion_flag": {
    ru: "Некорректный признак завершения диагностики",
    en: "Invalid completion flag",
    "zh-CN": "完成标志无效",
    fa: "پرچم تکمیل نامعتبر است",
  },

  // TLS & monitoring status texts
  "tls.check_failed": {
    ru: "Не удалось проверить TLS-сертификат",
    en: "The TLS certificate could not be checked.",
    "zh-CN": "无法检查 TLS 证书。",
    fa: "بررسی گواهی TLS ممکن نشد.",
  },
  "tls.expiry_missing": {
    ru: "Сервер не отдал срок TLS-сертификата",
    en: "The server did not return the TLS certificate expiry date.",
    "zh-CN": "服务器未返回 TLS 证书到期日期。",
    fa: "سرور تاریخ انقضای گواهی TLS را برنگرداند.",
  },
  "tls.dns_unreachable": {
    ru: "DNS домена не отвечает",
    en: "Domain DNS is not responding.",
    "zh-CN": "域名 DNS 无响应。",
    fa: "DNS دامنه پاسخ نمی‌دهد.",
  },
  "tls.port_unreachable": {
    ru: "HTTPS на порту 443 не отвечает",
    en: "HTTPS on port 443 is not responding.",
    "zh-CN": "端口 443 上的 HTTPS 无响应。",
    fa: "HTTPS روی درگاه ۴۴۳ پاسخ نمی‌دهد.",
  },
  "tls.timeout": {
    ru: "HTTPS-проверка превысила время ожидания",
    en: "HTTPS check timed out.",
    "zh-CN": "HTTPS 检查超时。",
    fa: "زمان بررسی HTTPS به پایان رسید.",
  },
  "tls.expired": {
    ru: "TLS-сертификат истёк",
    en: "The TLS certificate has expired.",
    "zh-CN": "TLS 证书已过期。",
    fa: "گواهی TLS منقضی شده است.",
  },
  "tls.altname_invalid": {
    ru: "TLS-сертификат выпущен для другого домена",
    en: "The TLS certificate was issued for another domain.",
    "zh-CN": "TLS 证书是为其他域名签发的。",
    fa: "گواهی TLS برای دامنهٔ دیگری صادر شده است.",
  },
  "tls.untrusted": {
    ru: "TLS-сертификат не доверен",
    en: "The TLS certificate is not trusted.",
    "zh-CN": "TLS 证书不受信任。",
    fa: "گواهی TLS مورد اعتماد نیست.",
  },

  // Operation runtime stages
  "operation.queued": {
    ru: "Операция поставлена в очередь",
    en: "Operation queued",
    "zh-CN": "操作已排队",
    fa: "عملیات در صف قرار گرفت",
  },
  "operation.delegating": {
    ru: "Передаём операцию root-agent",
    en: "Sending operation to root-agent",
    "zh-CN": "正在将操作发送给 root-agent",
    fa: "عملیات به root-agent فرستاده می‌شود",
  },
  "operation.credentials_rotating": {
    ru: "Перевыпускаем credentials",
    en: "Rotating credentials",
    "zh-CN": "正在轮换凭据",
    fa: "اطلاعات اتصال در حال تعویض است",
  },
  "operation.update_verifying": {
    ru: "Проверяем подпись и содержимое обновления",
    en: "Verifying the update signature and contents",
    "zh-CN": "正在验证更新签名和内容",
    fa: "در حال بررسی امضا و محتوای به‌روزرسانی",
  },
  "operation.update_snapshotting": {
    ru: "Создаём снимок данных",
    en: "Creating a data snapshot",
    "zh-CN": "正在创建数据快照",
    fa: "در حال ایجاد snapshot داده‌ها",
  },
  "operation.update_installing": {
    ru: "Устанавливаем новую версию",
    en: "Installing the new version",
    "zh-CN": "正在安装新版本",
    fa: "در حال نصب نسخهٔ جدید",
  },
  "operation.update_restarting": {
    ru: "Перезапускаем Outpost",
    en: "Restarting Outpost",
    "zh-CN": "正在重启 Outpost",
    fa: "در حال راه‌اندازی مجدد Outpost",
  },
  "operation.update_readiness": {
    ru: "Проверяем готовность новой версии",
    en: "Checking that the new version is ready",
    "zh-CN": "正在检查新版本是否就绪",
    fa: "در حال بررسی آماده بودن نسخهٔ جدید",
  },
  "operation.completed": {
    ru: "Готово",
    en: "Done",
    "zh-CN": "完成",
    fa: "انجام شد",
  },

  // Structured operation previews (replaces regex sentence matching)
  "operation.preview.service_restart.title": {
    ru: "Перезапустить службу",
    en: "Restart service",
    "zh-CN": "重启服务",
    fa: "راه‌اندازی مجدد سرویس",
  },
  "operation.preview.service_restart.change": {
    ru: "Служба {service} будет кратковременно недоступна",
    en: "Service {service} will be briefly unavailable",
    "zh-CN": "服务 {service} 将短暂不可用",
    fa: "سرویس {service} برای مدت کوتاهی در دسترس نخواهد بود",
  },
  "operation.preview.service_start.title": {
    ru: "Запустить {service}",
    en: "Start {service}",
    "zh-CN": "启动 {service}",
    fa: "راه‌اندازی {service}",
  },
  "operation.preview.service_start.change": {
    ru: "{service} снова начнёт принимать подключения",
    en: "{service} will start accepting connections again",
    "zh-CN": "{service} 将重新开始接受连接",
    fa: "{service} دوباره پذیرش اتصال‌ها را آغاز می‌کند",
  },
  "operation.preview.service_stop.title": {
    ru: "Остановить {service}",
    en: "Stop {service}",
    "zh-CN": "停止 {service}",
    fa: "توقف {service}",
  },
  "operation.preview.service_stop.change": {
    ru: "Текущие подключения через {service} прервутся, а новые перейдут к следующему способу по порядку",
    en: "Active connections through {service} will drop, and new ones will fall back to the next method in order",
    "zh-CN": "通过 {service} 的当前连接将中断，新连接将按顺序切换到下一种方式",
    fa: "اتصال‌های فعلی از طریق {service} قطع می‌شوند و اتصال‌های جدید به روش بعدی منتقل خواهند شد",
  },
  "operation.preview.engine_update.title": {
    ru: "Обновить {name} до {version}",
    en: "Update {name} to {version}",
    "zh-CN": "将 {name} 更新至 {version}",
    fa: "به‌روزرسانی {name} به {version}",
  },
  "operation.preview.engine_install.title": {
    ru: "Установить {name} {version}",
    en: "Install {name} {version}",
    "zh-CN": "安装 {name} {version}",
    fa: "نصب {name} {version}",
  },
  "operation.preview.engine_sha256": {
    ru: "Файлы движка будут проверены по SHA-256",
    en: "Engine files will be verified with SHA-256",
    "zh-CN": "将使用 SHA-256 验证引擎文件",
    fa: "فایل‌های موتور با SHA-256 بررسی می‌شوند",
  },
  "operation.preview.engine_restart_note": {
    ru: "Работающий движок перезапустится; остановленный останется остановленным",
    en: "A running engine will restart; a stopped engine will remain stopped",
    "zh-CN": "运行中的引擎将重启；已停止的引擎保持停止",
    fa: "موتور فعال بازراه‌اندازی می‌شود؛ موتور متوقف‌شده متوقف می‌ماند",
  },
  "operation.preview.engine_install_note": {
    ru: "Выбранный движок будет установлен и запущен",
    en: "The selected engine will be installed and started",
    "zh-CN": "将安装并启动所选引擎",
    fa: "موتور انتخاب‌شده نصب و راه‌اندازی می‌شود",
  },
  "operation.preview.engine_ports": {
    ru: "Публичные порты: {ports}",
    en: "Public ports: {ports}",
    "zh-CN": "公共端口：{ports}",
    fa: "درگاه‌های عمومی: {ports}",
  },
  "operation.preview.engine_awg_nat": {
    ru: "Будут созданы интерфейс outpost-awg, IPv4 forwarding и NAT для 10.78.0.0/16",
    en: "Creates outpost-awg, IPv4 forwarding and NAT for 10.78.0.0/16",
    "zh-CN": "将创建 outpost-awg 并为 10.78.0.0/16 启用 IPv4 转发和 NAT",
    fa: "رابط outpost-awg، مسیریابی IPv4 و NAT برای 10.78.0.0/16 ایجاد می‌شوند",
  },
  "operation.preview.nginx_reload.title": {
    ru: "Проверить и перечитать Nginx",
    en: "Validate and reload Nginx",
    "zh-CN": "验证并重新加载 Nginx",
    fa: "اعتبارسنجی و بارگذاری دوبارهٔ Nginx",
  },
  "operation.preview.nginx_reload.change": {
    ru: "Сначала будет выполнен nginx -t",
    en: "nginx -t will run first",
    "zh-CN": "将先运行 nginx -t",
    fa: "ابتدا nginx -t اجرا می‌شود",
  },
  "operation.preview.update_apply.title": {
    ru: "Обновить Outpost до {version}",
    en: "Update Outpost to {version}",
    "zh-CN": "将 Outpost 更新至 {version}",
    fa: "به‌روزرسانی Outpost به {version}",
  },
  "operation.preview.update_apply.change": {
    ru: "Во время перезапуска панель ненадолго станет недоступна",
    en: "The panel will be briefly unavailable while Outpost restarts",
    "zh-CN": "Outpost 重启期间，面板将短暂不可用",
    fa: "هنگام راه‌اندازی مجدد Outpost، پنل برای مدت کوتاهی در دسترس نخواهد بود",
  },
  "operation.preview.backup_export.title": {
    ru: "Создать резервную копию",
    en: "Create backup",
    "zh-CN": "创建备份",
    fa: "ایجاد نسخهٔ پشتیبان",
  },
  "operation.preview.backup_encrypted": {
    ru: "Архив будет защищён отдельным паролем",
    en: "The archive will be protected with a separate password",
    "zh-CN": "归档将使用单独密码保护",
    fa: "بایگانی با گذرواژه‌ای جداگانه محافظت می‌شود",
  },
  "operation.preview.backup_plain": {
    ru: "Архив будет создан без шифрования",
    en: "The archive will be created without encryption",
    "zh-CN": "归档将不加密",
    fa: "بایگانی بدون رمزگذاری ساخته می‌شود",
  },
  "operation.preview.connection_rotate.title": {
    ru: "Перевыпустить подключение «{name}»",
    en: "Rotate connection “{name}”",
    "zh-CN": "轮换连接“{name}”",
    fa: "تعویض اطلاعات اتصال «{name}»",
  },
  "operation.preview.connection_rotate.revoke": {
    ru: "Прежняя ссылка и credentials сразу перестанут работать",
    en: "The old link and credentials will stop working immediately",
    "zh-CN": "旧链接和凭据将立即失效",
    fa: "پیوند و اطلاعات اتصال قبلی فوراً از کار می‌افتند",
  },
  "operation.preview.connection_rotate.reconnect": {
    ru: "Все использующие это подключение устройства потребуется подключить заново",
    en: "Every device using this connection will need to reconnect",
    "zh-CN": "使用此连接的所有设备都需要重新连接",
    fa: "همهٔ دستگاه‌های استفاده‌کننده از این اتصال باید دوباره متصل شوند",
  },
  "operation.update_interrupted": {
    ru: "Обновление было прервано",
    en: "The update was interrupted.",
    "zh-CN": "更新已中断。",
    fa: "به‌روزرسانی متوقف شد.",
  },
  "connection.sync_interrupted": {
    ru: "Процесс остановился во время синхронизации",
    en: "The process stopped during synchronization.",
    "zh-CN": "同步过程中进程停止。",
    fa: "فرایند در حین همگام‌سازی متوقف شد.",
  },
  "operation.diagnostic_running": {
    ru: "Выполняется диагностика",
    en: "Diagnostic running",
    "zh-CN": "正在运行诊断",
    fa: "در حال اجرای عیب‌یابی",
  },
  "operation.diagnostic_completed": {
    ru: "Диагностика завершена",
    en: "Diagnostic completed",
    "zh-CN": "诊断已完成",
    fa: "عیب‌یابی کامل شد",
  },
  "operation.diagnostic_cancelled": {
    ru: "Диагностика отменена",
    en: "Diagnostic cancelled",
    "zh-CN": "诊断已取消",
    fa: "عیب‌یابی لغو شد",
  },
};

const textToCode = new Map<string, string>();
for (const [code, translations] of Object.entries(catalog)) {
  if (!translations.ru.includes("{")) textToCode.set(translations.ru, code);
  if (!translations.en.includes("{")) textToCode.set(translations.en, code);
}
textToCode.set("Неизвестный движок", "engine.not_found");

export function formatServerCode(key: string, language: Locale, params?: TranslationParams): string {
  const entry = catalog[key];
  if (!entry) return key;
  return interpolate(entry[language] ?? entry.en, params);
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([^}]+)\}/g, (match, name) =>
    params[name] === undefined ? match : String(params[name]),
  );
}

export function requestLanguage(
  request: Request,
  url: URL,
  owner?: { language?: Locale; scopes?: string[] } | null,
): Locale {
  const explicit = url.searchParams.get("lang");
  if (explicit !== null) return locale(explicit) ?? "en";
  if (owner?.language && !owner.scopes) return owner.language;
  const requested = request.headers.get("x-outpost-language");
  const cached = requestCookie(request, "outpost_language");
  return resolve([requested, cached, accept(request.headers.get("accept-language"))]);
}

export function localize(
  message: string,
  language: Locale,
  explicitCode?: string,
  params?: TranslationParams,
): string {
  const resolvedCode = explicitCode && catalog[explicitCode] ? explicitCode : catalog[message] ? message : textToCode.get(message);
  if (resolvedCode) return formatServerCode(resolvedCode, language, params);
  if (language === "ru") return message;
  if (!/[А-Яа-яЁё]/.test(message)) return message;
  return language === "en"
    ? "The request could not be completed."
    : language === "zh-CN"
      ? "无法完成请求。"
      : "انجام درخواست ممکن نشد.";
}

export function publicErrorCode(code: string): string {
  return code;
}

export function errorCode(message: string, status: number): string {
  const found = catalog[message] ? message : textToCode.get(message);
  if (!found) return `service.${status}`;
  return publicErrorCode(found);
}

export function localizePresentation<T>(value: T, language: Locale): T {
  return walkPresentation(value, language, false) as T;
}

function walkPresentation(value: unknown, language: Locale, translateScalar: boolean): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (!translateScalar) return value;
    return localize(value, language);
  }
  if (Array.isArray(value)) return value.map((item) => walkPresentation(item, language, translateScalar));
  if (typeof value !== "object") return value;

  const record = value as Record<string, unknown>;
  if (isPreviewWithDescriptors(record)) {
    const { descriptors, ...rest } = record;
    return {
      ...walkObjectEntries(rest, language),
      title: formatServerCode(descriptors.title.key, language, descriptors.title.params),
      changes: descriptors.changes.map((item) => formatServerCode(item.key, language, item.params)),
    };
  }
  return walkObjectEntries(record, language);
}

function walkObjectEntries(record: Record<string, unknown>, language: Locale): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    if (key === "events" && Array.isArray(item)) {
      result[key] = item;
      continue;
    }
    const localizable = ["title", "message", "description", "changes", "error", "lastError"].includes(key);
    result[key] = walkPresentation(item, language, localizable);
  }
  return result;
}

function isPreviewWithDescriptors(
  record: Record<string, unknown>,
): record is Record<string, unknown> & {
  descriptors: { title: LocalizedDescriptor; changes: LocalizedDescriptor[] };
} {
  const descriptors = record.descriptors;
  if (!descriptors || typeof descriptors !== "object") return false;
  const candidate = descriptors as { title?: { key?: unknown }; changes?: unknown };
  return typeof candidate.title?.key === "string" && Array.isArray(candidate.changes);
}

export function languageCookie(language: Locale) {
  const secure = config.origin.startsWith("https://") ? "; Secure" : "";
  return `outpost_language=${encodeURIComponent(language)}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
}

function requestCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
