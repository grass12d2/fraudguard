import { Router } from "express";

import { pool } from "../db.js";
import { redis } from "../redis.js";
import { decrypt } from "../security/crypto.js";
import { verifyTotp } from "../security/totp.js";
import { requireAuth } from "../middleware/auth.js";
import { assessTransfer } from "../services/fraudEngine.js";
import { createDeviceFingerprint, isValidDeviceId } from "../services/deviceTracker.js";
import { logEvent } from "../services/securityEvents.js";

const router = Router();

router.use(requireAuth);

// Получение истории переводов текущего пользователя
router.get("/", async (req, res, next) => {
    const user = res.locals.user as {
        id: number;
    };

    const rawLimit = Number(req.query.limit ?? 20);
    const rawOffset = Number(req.query.offset ?? 0);

    if (
        !Number.isInteger(rawLimit) ||
        rawLimit < 1 ||
        rawLimit > 100 ||
        !Number.isInteger(rawOffset) ||
        rawOffset < 0
    ) {
        res.status(400).json({
            error: "Некорректные параметры пагинации",
        });
        return;
    }

    try {
        const result = await pool.query(
            `SELECT
                id,
                recipient,
                amount,
                status,
                risk_score,
                reasons,
                ip,
                created_at
             FROM transfers
             WHERE user_id = $1
             ORDER BY created_at DESC, id DESC
             LIMIT $2 OFFSET $3`,
            [user.id, rawLimit, rawOffset],
        );

        const countResult = await pool.query(
            `SELECT COUNT(*)::int AS total
             FROM transfers
             WHERE user_id = $1`,
            [user.id],
        );

        res.status(200).json({
            items: result.rows,
            pagination: {
                limit: rawLimit,
                offset: rawOffset,
                total: Number(countResult.rows[0].total),
            },
        });
    } catch (error) {
        next(error);
    }
});

// Создание перевода с проверкой риска
router.post("/", async (req, res, next) => {
    const user = res.locals.user as {
        id: number;
        email: string;
        balance: number | string;
        totp_enabled: boolean;
    };

    const amount = Number(req.body.amount);
    const recipient =
        typeof req.body.recipient === "string"
            ? req.body.recipient.trim()
            : "";

    const clientFingerprint = req.header("X-Device-Id") ?? "";
    const userAgent = req.header("User-Agent") ?? "";
    const fingerprint = createDeviceFingerprint(clientFingerprint, userAgent);
    const ip = req.ip ?? "unknown";

    if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isSafeInteger(Math.round(amount * 100)) ||
        !recipient ||
        recipient.length > 255
    ) {
        res.status(400).json({
            error: "Некорректная сумма или получатель",
        });
        return;
    }

    if (!isValidDeviceId(clientFingerprint)) {
        res.status(400).json({
            error: "Некорректный отпечаток устройства",
        });
        return;
    }

    const db = await pool.connect();

    try {
        await db.query("BEGIN");

        const accountResult = await db.query(
            `SELECT id, balance, status, totp_enabled
             FROM users
             WHERE id = $1
             FOR UPDATE`,
            [user.id],
        );

        const account = accountResult.rows[0] as {
            id: number;
            balance: string;
            status: string;
            totp_enabled: boolean;
        } | undefined;

        if (!account || account.status !== "active") {
            await db.query("ROLLBACK");
            res.status(403).json({
                error: "Аккаунт недоступен",
            });
            return;
        }

        if (Number(account.balance) < amount) {
            await db.query("ROLLBACK");
            res.status(400).json({
                error: "Недостаточно средств",
            });
            return;
        }

        const risk = await assessTransfer({
            userId: user.id,
            amount,
            recipient,
            ip,
            clientFingerprint,
            userAgent,
            now: new Date(),
            db,
        });

        const status =
            risk.decision === "allow"
                ? "completed"
                : risk.decision === "review"
                    ? "review"
                    : "blocked";

        const transferResult = await db.query(
            `INSERT INTO transfers
                (user_id, recipient, amount, status, risk_score,
                 reasons, ip, fingerprint)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id`,
            [
                user.id,
                recipient,
                amount,
                status,
                risk.score,
                JSON.stringify(risk.reasons),
                ip,
                fingerprint,
            ],
        );

        const transferId = transferResult.rows[0].id as number;

        if (risk.decision === "allow") {
            await db.query(
                `UPDATE users
                 SET balance = balance - $1
                 WHERE id = $2`,
                [amount, user.id],
            );
        }

        let frozen = false;

        if (risk.decision === "block") {
            const blockedResult = await db.query(
                `SELECT COUNT(*)::int AS count
                 FROM transfers
                 WHERE user_id = $1
                   AND status = 'blocked'
                   AND created_at >= NOW() - INTERVAL '24 hours'`,
                [user.id],
            );

            if (Number(blockedResult.rows[0].count) >= 3) {
                await db.query(
                    `UPDATE users
                     SET status = 'frozen'
                     WHERE id = $1`,
                    [user.id],
                );
                frozen = true;
            }
        }

        await db.query("COMMIT");

        const eventByDecision = {
            allow: { type: "TRANSFER_COMPLETED", severity: "info" },
            review: { type: "TRANSFER_REVIEW", severity: "medium" },
            block: { type: "TRANSFER_BLOCKED", severity: "high" },
        } as const;

        await logEvent({
            ...eventByDecision[risk.decision],
            userId: user.id,
            email: user.email,
            ip,
            details: {
                transferId,
                amount,
                recipient,
                riskScore: risk.score,
                reasons: risk.reasons,
            },
        });

        if (frozen) {
            await logEvent({
                type: "ACCOUNT_FROZEN",
                severity: "critical",
                userId: user.id,
                email: user.email,
                ip,
                details: {
                    reason: "3 заблокированные операции за 24 часа",
                    transferId,
                },
            });
        }

        if (risk.decision === "allow") {
            res.status(201).json({
                id: transferId,
                status: "completed",
                risk: {
                    score: risk.score,
                    reasons: risk.reasons,
                    status: risk.decision,
                },
            });
            return;
        }

        if (risk.decision === "review") {
            res.status(202).json({
                id: transferId,
                status: "review",
                risk: {
                    score: risk.score,
                    reasons: risk.reasons,
                    status: risk.decision,
                },
                next: account.totp_enabled
                    ? "confirm_totp"
                    : "wait_for_analyst",
            });
            return;
        }

        res.status(403).json({
            id: transferId,
            status: "blocked",
            risk: {
                score: risk.score,
                reasons: risk.reasons,
                status: risk.decision,
            },
        });
    } catch (error) {
        await db.query("ROLLBACK").catch(() => undefined);
        next(error);
    } finally {
        db.release();
    }
});


// Подтверждение перевода с помощью TOTP
router.post("/:id/confirm", async (req, res, next) => {
    const user = res.locals.user as {
        id: number;
        email: string;
    };

    const transferId = Number(req.params.id);
    const code =
        typeof req.body.code === "string"
            ? req.body.code.trim()
            : "";

    if (
        !Number.isSafeInteger(transferId) ||
        transferId <= 0 ||
        !/^\d{6}$/.test(code)
    ) {
        res.status(400).json({
            error: "Некорректный идентификатор перевода или код",
        });
        return;
    }

    const db = await pool.connect();

    try {
        await db.query("BEGIN");

        const accountResult = await db.query(
            `SELECT balance, totp_enabled, totp_secret
             FROM users
             WHERE id = $1
             FOR UPDATE`,
            [user.id],
        );

        const account = accountResult.rows[0] as {
            balance: string;
            totp_enabled: boolean;
            totp_secret: string | null;
        } | undefined;

        if (
            !account ||
            !account.totp_enabled ||
            !account.totp_secret
        ) {
            await db.query("ROLLBACK");
            res.status(403).json({
                error: "Двухфакторная аутентификация не включена",
            });
            return;
        }

        const transferResult = await db.query(
            `SELECT id, amount, recipient
             FROM transfers
             WHERE id = $1
               AND user_id = $2
               AND status = 'review'
             FOR UPDATE`,
            [transferId, user.id],
        );

        const transfer = transferResult.rows[0] as {
            id: number;
            amount: string;
            recipient: string;
        } | undefined;

        if (!transfer) {
            await db.query("ROLLBACK");
            res.status(404).json({
                error: "Перевод не найден или уже обработан",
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

        const step = verifyTotp(
            decrypt(account.totp_secret),
            code,
        );

        if (step === null) {
            await db.query("ROLLBACK");
            res.status(400).json({
                error: "Неверный или просроченный код TOTP",
            });
            return;
        }

        const replayKey = `totp:used:${user.id}:${step}`;
        const replayResult = await redis.set(
            replayKey,
            "1",
            "EX",
            120,
            "NX",
        );

        if (replayResult !== "OK") {
            await db.query("ROLLBACK");
            res.status(409).json({
                error: "Код TOTP уже использован",
            });
            return;
        }

        await db.query(
            `UPDATE users
             SET balance = balance - $1
             WHERE id = $2`,
            [amount, user.id],
        );

        await db.query(
            `UPDATE transfers
             SET status = 'completed'
             WHERE id = $1
               AND user_id = $2`,
            [transferId, user.id],
        );

        await db.query("COMMIT");

        await logEvent({
            type: "TRANSFER_CONFIRMED",
            severity: "low",
            userId: user.id,
            email: user.email,
            ip: req.ip ?? "unknown",
            details: {
                transferId,
                amount,
                recipient: transfer.recipient,
                method: "TOTP",
            },
        });

        res.status(200).json({
            id: transferId,
            status: "completed",
        });
    } catch (error) {
        await db.query("ROLLBACK").catch(() => undefined);
        next(error);
    } finally {
        db.release();
    }
});

export default router;
