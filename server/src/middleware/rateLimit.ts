import { rateLimit } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";

import { redis } from "../redis.js";
import { logEvent } from "../services/securityEvents.js";

// Счётчики хранятся в Redis: лимит общий для всех экземпляров
// приложения и не сбрасывается при перезапуске процесса
const store = (prefix: string) =>
    new RedisStore({
        prefix,
        sendCommand: (command: string, ...args: string[]) =>
            redis.call(command, ...args) as Promise<RedisReply>,
    });

function limiter(name: string, windowMs: number, limit: number) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        store: store(`rl:${name}:`),
        handler: (req, res, _next, options) => {
            logEvent({
                type: "RATE_LIMITED",
                severity: "low",
                ip: req.ip ?? "unknown",
                details: { limiter: name, path: req.originalUrl },
            }).catch((err: unknown) => console.error(err));

            res.status(options.statusCode).json({
                error: "Слишком много запросов, повторите позже",
            });
        },
    });
}

// Весь API: 300 запросов в минуту с одного IP
export const apiLimiter = limiter("api", 60_000, 300);

// Вход и регистрация: 10 запросов в минуту с одного IP
export const authLimiter = limiter("auth", 60_000, 10);

// Создание переводов: 20 запросов в минуту с одного IP
export const transferLimiter = limiter("transfer", 60_000, 20);
