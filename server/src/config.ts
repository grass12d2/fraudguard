
import "dotenv/config";

// Значение для app.set("trust proxy"): "true"/"false" → boolean,
// число → количество доверенных прокси; пусто или мусор → 0 (не доверять)
function parseTrustProxy(value: string | undefined): boolean | number {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "true") return true;
  if (v === "false" || v === "") return 0;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),

  isProd: process.env.NODE_ENV === "production",

  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://fraudguard:fraudguard@localhost:5432/fraudguard",

  redisUrl:
    process.env.REDIS_URL ?? "redis://localhost:6379",

  jwtSecret:
    process.env.JWT_SECRET ?? "dev-only-change-this-secret",

  dataKey:
    process.env.DATA_KEY ?? "0123456789abcdef".repeat(4),

  appUrl:
    process.env.APP_URL ?? "http://localhost:5173",

  mailMode:
    process.env.MAIL_MODE ?? "smtp",

  smtpHost:
    process.env.SMTP_HOST ?? "127.0.0.1",

  smtpPort:
    Number(process.env.SMTP_PORT ?? 1025),

  // Число доверенных прокси перед приложением (1 — nginx).
  // Значения "true"/"false" Express тоже понимает, а Number("true") дал бы NaN
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),

  adminEmail:
    process.env.ADMIN_EMAIL ?? "admin@fraudguard.local",

  adminPassword:
    process.env.ADMIN_PASSWORD ?? "Admin#Passw0rd!",
};
