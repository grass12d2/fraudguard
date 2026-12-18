import { Router } from "express";

import { pool } from "../db.js";
import { redis } from "../redis.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { logEvent } from "../services/securityEvents.js";

const router = Router();

router.use(requireAuth, requireRole("admin"));

// Получение статистики административной панели
router.get("/stats", async (_req, res, next) => {
    try {
        const result = await pool.query(`
            SELECT
                (SELECT COUNT(*) FROM users
                 WHERE role = 'user') AS total_users,

                (SELECT COUNT(*) FROM users
                 WHERE status = 'frozen') AS frozen_accounts,

                (SELECT COUNT(*) FROM transfers
                 WHERE status = 'review') AS pending_transfers,

                (SELECT COUNT(*) FROM transfers
                 WHERE status = 'completed'
                   AND created_at >= CURRENT_DATE) AS completed_today,

                (SELECT COUNT(*) FROM transfers
                 WHERE status = 'blocked'
                   AND created_at >= CURRENT_DATE) AS blocked_today,

                (SELECT COUNT(*) FROM security_events
                 WHERE created_at >= CURRENT_DATE) AS events_today
        `);

        res.json(result.rows[0]);
    } catch (error) {
        next(error);
    }
});

// Получение очереди переводов на проверку
router.get("/transfers/review", async (req, res, next) => {
    try {
        const limit = Math.min(
            Math.max(Number(req.query.limit) || 20, 1),
            100,
        );

        const offset = Math.max(
            Number(req.query.offset) || 0,
            0,
        );

        const result = await pool.query(
            `SELECT
                t.id,
                t.user_id,
                u.email,
                t.recipient,
                t.amount,
                t.risk_score,
                t.reasons,
                t.ip,
                t.created_at
             FROM transfers t
             JOIN users u ON u.id = t.user_id
             WHERE t.status = 'review'
             ORDER BY t.created_at ASC
             LIMIT $1 OFFSET $2`,
            [limit, offset],
        );

        const count = await pool.query(
            "SELECT COUNT(*) FROM transfers WHERE status = 'review'",
        );

        res.json({
            items: result.rows,
            pagination: {
                limit,
                offset,
                total: Number(count.rows[0].count),
            },
        });
    } catch (error) {
        next(error);
    }
});

// Одобрение перевода администратором
router.post("/transfers/:id/approve", async (req, res, next) => {
    const transferId = Number(req.params.id);
    const admin = res.locals.user as {
        id: number;
        email: string;
    };

    if (!Number.isSafeInteger(transferId) || transferId <= 0) {
        res.status(400).json({
            error: "Некорректный идентификатор перевода",
        });
        return;
    }

    const db = await pool.connect();

    try {
        await db.query("BEGIN");

        // Сначала определяем владельца перевода
        const ownerResult = await db.query(
            "SELECT user_id FROM transfers WHERE id = $1",
            [transferId],
        );

        if (ownerResult.rowCount === 0) {
            await db.query("ROLLBACK");
            res.status(404).json({
                error: "Перевод не найден",
            });
            return;
        }

        const userId = Number(ownerResult.rows[0].user_id);

        // Блокируем счёт пользователя
        const accountResult = await db.query(
            `SELECT id, email, balance, status
             FROM users
             WHERE id = $1
             FOR UPDATE`,
            [userId],
        );

        const account = accountResult.rows[0] as {
            id: number;
            email: string;
            balance: string;
            status: string;
        } | undefined;

        // Затем блокируем сам перевод
        const transferResult = await db.query(
            `SELECT id, amount, recipient, status
             FROM transfers
             WHERE id = $1 AND user_id = $2
             FOR UPDATE`,
            [transferId, userId],
        );

        const transfer = transferResult.rows[0] as {
            id: number;
            amount: string;
            recipient: string;
            status: string;
        } | undefined;

        if (!account || !transfer) {
            await db.query("ROLLBACK");
            res.status(404).json({
                error: "Перевод или счёт не найден",
            });
            return;
        }

        if (transfer.status !== "review") {
            await db.query("ROLLBACK");
            res.status(409).json({
                error: "Перевод уже обработан",
            });
            return;
        }

        if (account.status !== "active") {
            await db.query("ROLLBACK");
            res.status(403).json({
                error: "Учётная запись заморожена",
            });
            return;
        }

        const amount = Number(transfer.amount);

        if (Number(account.balance) < amount) {
            await db.query("ROLLBACK");
            res.status(400).json({
                error: "Недостаточно средств",
            });
            return;
        }

        await db.query(
            `UPDATE users
             SET balance = balance - $1
             WHERE id = $2`,
            [amount, userId],
        );

        await db.query(
            `UPDATE transfers
             SET status = 'completed'
             WHERE id = $1 AND status = 'review'`,
            [transferId],
        );

        await db.query("COMMIT");

        await logEvent({
            type: "TRANSFER_ADMIN_APPROVED",
            severity: "medium",
            userId,
            email: account.email,
            ip: req.ip ?? "unknown",
            details: {
                transferId,
                amount,
                recipient: transfer.recipient,
                adminId: admin.id,
                adminEmail: admin.email,
            },
        }).catch((error) => {
            console.error("Не удалось записать событие:", error);
        });

        res.json({
            id: transferId,
            status: "completed",
            message: "Перевод одобрен администратором",
        });
    } catch (error) {
        await db.query("ROLLBACK").catch(() => undefined);
        next(error);
    } finally {
        db.release();
    }
});

// Отклонение перевода администратором
router.post("/transfers/:id/reject", async (req, res, next) => {
    const transferId = Number(req.params.id);
    const admin = res.locals.user as {
        id: number;
        email: string;
    };

    if (!Number.isSafeInteger(transferId) || transferId <= 0) {
        res.status(400).json({
            error: "Некорректный идентификатор перевода",
        });
        return;
    }

    const db = await pool.connect();

    try {
        await db.query("BEGIN");

        const ownerResult = await db.query(
            "SELECT user_id FROM transfers WHERE id = $1",
            [transferId],
        );

        if (ownerResult.rowCount === 0) {
            await db.query("ROLLBACK");
            res.status(404).json({
                error: "Перевод не найден",
            });
            return;
        }

        const userId = Number(ownerResult.rows[0].user_id);

        await db.query(
            "SELECT id FROM users WHERE id = $1 FOR UPDATE",
            [userId],
        );

        const transferResult = await db.query(
            `SELECT id, recipient, amount, status
             FROM transfers
             WHERE id = $1 AND user_id = $2
             FOR UPDATE`,
            [transferId, userId],
        );

        const transfer = transferResult.rows[0] as {
            id: number;
            recipient: string;
            amount: string;
            status: string;
        } | undefined;

        if (!transfer) {
            await db.query("ROLLBACK");
            res.status(404).json({
                error: "Перевод не найден",
            });
            return;
        }

        if (transfer.status !== "review") {
            await db.query("ROLLBACK");
            res.status(409).json({
                error: "Перевод уже обработан",
            });
            return;
        }

        await db.query(
            `UPDATE transfers
             SET status = 'rejected'
             WHERE id = $1 AND status = 'review'`,
            [transferId],
        );

        await db.query("COMMIT");

        await logEvent({
            type: "TRANSFER_ADMIN_REJECTED",
            severity: "medium",
            userId,
            ip: req.ip ?? "unknown",
            details: {
                transferId,
                amount: Number(transfer.amount),
                recipient: transfer.recipient,
                adminId: admin.id,
                adminEmail: admin.email,
            },
        }).catch((error) => {
            console.error("Не удалось записать событие:", error);
        });

        res.json({
            id: transferId,
            status: "rejected",
            message: "Перевод отклонён администратором",
        });
    } catch (error) {
        await db.query("ROLLBACK").catch(() => undefined);
        next(error);
    } finally {
        db.release();
    }
});

// Получение списка заблокированных IP-адресов
router.get("/blocked-ips", async (_req, res, next) => {
    try {
        const items: Array<{
            ip: string;
            ttl: number;
        }> = [];

        let cursor = "0";

        do {
            const [nextCursor, keys] = await redis.scan(
                cursor,
                "MATCH",
                "block:ip:*",
                "COUNT",
                100,
            );

            cursor = nextCursor;

            for (const key of keys) {
                const ttl = await redis.ttl(key);

                if (ttl > 0) {
                    items.push({
                        ip: key.slice("block:ip:".length),
                        ttl,
                    });
                }
            }
        } while (cursor !== "0");

        res.json({
            items,
            total: items.length,
        });
    } catch (error) {
        next(error);
    }
});

// Получение списка замороженных учётных записей
router.get("/frozen-accounts", async (_req, res, next) => {
    try {
        const result = await pool.query(
            `SELECT id, email, balance, created_at
             FROM users
             WHERE status = 'frozen'
             ORDER BY id`,
        );

        res.json({
            items: result.rows,
            total: result.rowCount,
        });
    } catch (error) {
        next(error);
    }
});

// Разморозка учётной записи
router.post("/accounts/:id/unfreeze", async (req, res, next) => {
    const userId = Number(req.params.id);
    const admin = res.locals.user as {
        id: number;
        email: string;
    };

    if (!Number.isSafeInteger(userId) || userId <= 0) {
        res.status(400).json({
            error: "Некорректный идентификатор пользователя",
        });
        return;
    }

    try {
        const result = await pool.query(
            `UPDATE users
             SET status = 'active'
             WHERE id = $1 AND status = 'frozen'
             RETURNING id, email, status`,
            [userId],
        );

        if (result.rowCount === 0) {
            res.status(404).json({
                error: "Замороженная учётная запись не найдена",
            });
            return;
        }

        const account = result.rows[0];

        await logEvent({
            type: "ACCOUNT_UNFROZEN",
            severity: "medium",
            userId,
            email: account.email,
            ip: req.ip ?? "unknown",
            details: {
                adminId: admin.id,
                adminEmail: admin.email,
            },
        });

        res.json({
            user: account,
            message: "Учётная запись разблокирована",
        });
    } catch (error) {
        next(error);
    }
});

// Список пользователей
router.get("/users", async (_req, res, next) => {
    try {
        const result = await pool.query(
            `SELECT id, email, role, status, balance,
                    email_verified, totp_enabled, created_at
             FROM users
             ORDER BY id`,
        );

        res.json({
            items: result.rows,
            total: result.rowCount,
        });
    } catch (error) {
        next(error);
    }
});

// Снятие блокировки IP-адреса
router.post("/blocked-ips/:ip/unblock", async (req, res, next) => {
    const ip = req.params.ip;
    const admin = res.locals.user as {
        id: number;
        email: string;
    };

    if (!/^[0-9a-fA-F:.]{2,45}$/.test(ip)) {
        res.status(400).json({ error: "Некорректный IP-адрес" });
        return;
    }

    try {
        const removed = await redis.del(
            `block:ip:${ip}`,
            `lf:ip:${ip}`,
            `cs:ip:${ip}`,
        );

        await logEvent({
            type: "IP_UNBLOCKED",
            severity: "medium",
            ip,
            details: {
                adminId: admin.id,
                adminEmail: admin.email,
                removedKeys: removed,
            },
        });

        res.json({ ip, message: "Блокировка IP снята" });
    } catch (error) {
        next(error);
    }
});

// Получение журнала событий с фильтром по уровню серьёзности
router.get("/events", async (req, res, next) => {
    try {
        const allowedSeverities = [
            "info",
            "low",
            "medium",
            "high",
            "critical",
        ];

        const severity =
            typeof req.query.severity === "string"
                ? req.query.severity
                : undefined;

        if (
            severity &&
            !allowedSeverities.includes(severity)
        ) {
            res.status(400).json({
                error: "Некорректный уровень серьёзности",
            });
            return;
        }

        const limit = Math.min(
            Math.max(Number(req.query.limit) || 50, 1),
            200,
        );

        const offset = Math.max(
            Number(req.query.offset) || 0,
            0,
        );

        const result = await pool.query(
            `SELECT
                id, user_id, email, type, severity,
                ip, details, created_at
             FROM security_events
             WHERE ($1::text IS NULL OR severity = $1)
             ORDER BY created_at DESC
             LIMIT $2 OFFSET $3`,
            [severity ?? null, limit, offset],
        );

        res.json({
            items: result.rows,
            pagination: {
                limit,
                offset,
            },
        });
    } catch (error) {
        next(error);
    }
});

export default router;
