// Общие функции отображения данных: суммы, статусы, события безопасности

export type Severity = "info" | "low" | "medium" | "high" | "critical";
export type TransferStatus = "completed" | "review" | "blocked" | "rejected";
export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger" | "critical";

export interface RiskReason {
  rule: string;
  points: number;
  description: string;
}

export const money = (value: number | string) =>
  Number(value).toLocaleString("ru-RU", { maximumFractionDigits: 2 });

export const maskCard = (recipient: string) =>
  recipient.length > 4 ? `•••• ${recipient.slice(-4)}` : recipient;

export const STATUS: Record<TransferStatus, { label: string; tone: BadgeTone }> = {
  completed: { label: "Выполнен", tone: "success" },
  review: { label: "На проверке", tone: "warning" },
  blocked: { label: "Заблокирован", tone: "danger" },
  rejected: { label: "Отклонён", tone: "neutral" },
};

export const SEVERITIES: Severity[] = ["info", "low", "medium", "high", "critical"];

export const SEVERITY: Record<Severity, { label: string; tone: BadgeTone }> = {
  info: { label: "Инфо", tone: "neutral" },
  low: { label: "Низкий", tone: "info" },
  medium: { label: "Средний", tone: "warning" },
  high: { label: "Высокий", tone: "danger" },
  critical: { label: "Критический", tone: "critical" },
};

const EVENT_LABEL: Record<string, string> = {
  REGISTERED: "Регистрация",
  EMAIL_VERIFIED: "Почта подтверждена",
  LOGIN_SUCCESS: "Успешный вход",
  LOGIN_FAILED: "Неудачный вход",
  ACCOUNT_LOCKED: "Временная блокировка входа",
  CREDENTIAL_STUFFING: "Подбор учётных данных",
  IP_BLOCKED: "IP-адрес заблокирован",
  IP_UNBLOCKED: "IP-адрес разблокирован",
  RATE_LIMITED: "Превышен лимит запросов",
  ACCOUNT_FROZEN: "Учётная запись заморожена",
  ACCOUNT_UNFROZEN: "Учётная запись разморожена",
  TOTP_ENABLED: "2FA включена",
  TOTP_FAILED: "Неверный код 2FA",
  TOTP_REPLAY: "Повтор кода 2FA",
  NEW_DEVICE_LOGIN: "Вход с нового устройства",
  NEW_NETWORK_LOGIN: "Вход из новой сети",
  TRANSFER_COMPLETED: "Перевод выполнен",
  TRANSFER_REVIEW: "Перевод на проверке",
  TRANSFER_BLOCKED: "Перевод заблокирован",
  TRANSFER_CONFIRMED: "Перевод подтверждён",
  TRANSFER_ADMIN_APPROVED: "Перевод одобрен аналитиком",
  TRANSFER_ADMIN_REJECTED: "Перевод отклонён аналитиком",
};

export const eventLabel = (type: string) => EVENT_LABEL[type] ?? type;

const REASON_LABEL: Record<string, string> = {
  ACCOUNT_LOCKED: "вход временно заблокирован",
  IP_BLOCKED: "IP-адрес в чёрном списке",
};

// Краткое описание браузера вместо полной строки User-Agent
function shortUserAgent(ua: string): string {
  const browser =
    /Edg\//.test(ua) ? "Edge"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari"
    : /curl\//i.test(ua) ? "curl"
    : /node/i.test(ua) ? "Node.js"
    : null;
  const os =
    /Android/.test(ua) ? "Android"
    : /iPhone|iPad/.test(ua) ? "iOS"
    : /Mac OS X/.test(ua) ? "macOS"
    : /Windows/.test(ua) ? "Windows"
    : /Linux/.test(ua) ? "Linux"
    : null;
  if (!browser) return ua.length > 32 ? `${ua.slice(0, 32)}…` : ua;
  return os ? `${browser}, ${os}` : browser;
}

type Formatter = (value: unknown, all: Record<string, unknown>) => string | null;

const DETAIL_FIELDS: Record<string, { label: string; format?: Formatter }> = {
  transferId: { label: "Перевод", format: (v) => `№${String(v)}` },
  amount: { label: "Сумма", format: (v) => `${money(v as number)} ₽` },
  recipient: { label: "Получатель", format: (v) => maskCard(String(v)) },
  riskScore: { label: "Риск", format: (v) => `${String(v)} / 100` },
  reasons: {
    label: "Причины",
    format: (v) =>
      Array.isArray(v) && v.length > 0
        ? (v as RiskReason[]).map((r) => r.description).join("; ")
        : null,
  },
  method: { label: "Способ" },
  failures: { label: "Неудачных попыток" },
  accountFailures: { label: "Ошибок по учётной записи" },
  ipFailures: { label: "Ошибок с IP" },
  distinctEmails: { label: "Разных адресов" },
  reason: { label: "Причина", format: (v) => REASON_LABEL[String(v)] ?? String(v) },
  limiter: { label: "Ограничитель" },
  path: { label: "Путь" },
  adminEmail: { label: "Аналитик" },
  adminId: {
    label: "Аналитик",
    // Идентификатор показываем, только если нет адреса аналитика
    format: (v, all) => (all.adminEmail ? null : `№${String(v)}`),
  },
  removedKeys: {
    label: "Снято ограничений",
    format: (v) => String(Array.isArray(v) ? v.length : v),
  },
  fingerprint: {
    label: "Устройство",
    format: (v) => `${String(v).slice(0, 10)}…`,
  },
  userAgent: { label: "Браузер", format: (v) => shortUserAgent(String(v)) },
  previousNetwork: { label: "Прежняя сеть" },
  currentNetwork: { label: "Новая сеть" },
};

export interface DetailItem {
  key: string;
  label: string;
  value: string;
}

// Преобразование JSON-подробностей события в пары «название — значение»
export function describeDetails(details: Record<string, unknown>): DetailItem[] {
  const items: DetailItem[] = [];
  for (const [key, raw] of Object.entries(details ?? {})) {
    if (raw === null || raw === undefined || raw === "") continue;
    const field = DETAIL_FIELDS[key];
    const value = field?.format
      ? field.format(raw, details)
      : typeof raw === "object"
        ? JSON.stringify(raw)
        : String(raw);
    if (value === null) continue;
    items.push({ key, label: field?.label ?? key, value });
  }
  return items;
}
