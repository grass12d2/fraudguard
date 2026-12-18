import express, {
    type ErrorRequestHandler,
} from "express";

import cookieParser from "cookie-parser";
import helmet from "helmet";

import { config } from "./config.js";
import { pool, migrate } from "./db.js";
import { hashPassword } from "./security/password.js";
import { redis } from "./redis.js";
import { authRouter } from "./routes/auth.js";
import adminRouter from "./routes/admin.js";
import transfersRouter from "./routes/transfers.js";
import { ipBlocklist } from "./middleware/ipBlocklist.js";
import {
    apiLimiter,
    authLimiter,
    transferLimiter,
} from "./middleware/rateLimit.js";

const app = express();

// Сколько обратных прокси считать доверенными при определении req.ip
app.set("trust proxy", config.trustProxy);
// Не раскрываем, что сервер работает на Express
app.disable("x-powered-by");
// Заголовки безопасности: CSP, X-Content-Type-Options, X-Frame-Options, HSTS...
app.use(helmet());
// Тела больше 10 КБ отклоняются с кодом 413
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

// Проверка работоспособности — без лимитов
app.get("/api/health", async (_req, res, next) => {
    try {
        await pool.query("SELECT 1");
        await redis.ping();

        res.json({
            status: "ok",
            database: "connected",
            redis: "connected",
        });
    } catch (error) {
        next(error);
    }
});

// Дешёвые проверки — раньше дорогих (scrypt, запросы к БД)
app.use("/api", ipBlocklist, apiLimiter);

// Вход и регистрация: отдельный строгий лимит
app.use(
    ["/api/auth/register", "/api/auth/login"],
    authLimiter,
);

// Создание перевода: отдельный лимит только на POST /api/transfers
app.post("/api/transfers", transferLimiter);

app.use("/api/auth", authRouter);
app.use("/api/transfers", transfersRouter);
app.use("/api/admin", adminRouter);

app.use((_req, res) => {
    res.status(404).json({
        error: "Not found",
    });
});

// Централизованный обработчик ошибок: без стека вызовов в ответе
const errorHandler: ErrorRequestHandler = (
    err,
    _req,
    res,
    _next
) => {
    const type = (err as { type?: string }).type;

    if (type === "entity.too.large") {
        res.status(413).json({ error: "Слишком большой запрос" });
        return;
    }

    if (type === "entity.parse.failed") {
        res.status(400).json({ error: "Некорректный JSON" });
        return;
    }

    console.error(err);

    res.status(500).json({
        error: "Internal server error",
    });
};

app.use(errorHandler);

async function startServer() {
    try {
        await pool.query("SELECT 1");
        await redis.ping();

        await migrate();

        // Создание административной учётной записи
        if (
            config.isProd &&
            (!process.env.ADMIN_EMAIL?.trim() || !process.env.ADMIN_PASSWORD)
        ) {
            throw new Error(
                "ADMIN_EMAIL и ADMIN_PASSWORD обязательны в production",
            );
        }

        const adminHash = await hashPassword(config.adminPassword);

        const adminResult = await pool.query(
            `INSERT INTO users (email, password_hash, role, email_verified)
             VALUES ($1, $2, 'admin', TRUE)
             ON CONFLICT (email) DO NOTHING
             RETURNING id`,
            [config.adminEmail, adminHash],
        );

        if (adminResult.rowCount === 0) {
            const existingAdmin = await pool.query(
                "SELECT role FROM users WHERE email = $1",
                [config.adminEmail],
            );

            if (existingAdmin.rows[0]?.role !== "admin") {
                throw new Error(
                    "ADMIN_EMAIL уже занят учётной записью без прав администратора",
                );
            }

            console.log("Администратор уже существует.");
        } else {
            console.log("Администратор успешно создан.");
        }

        const server = app.listen(config.port, () => {
            console.log(
                `FraudGuard server running at http://localhost:${config.port}`
            );
        });

        // Защита от Slowloris: ограничение времени на заголовки и весь запрос
        server.headersTimeout = 10_000;
        server.requestTimeout = 15_000;
        server.keepAliveTimeout = 5_000;
    } catch (error) {
        console.error("Failed to start server:", error);

        await pool.end();
        redis.disconnect();

        process.exit(1);
    }
}

startServer();
