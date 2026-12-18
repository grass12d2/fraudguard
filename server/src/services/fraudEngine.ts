import type { PoolClient } from "pg";

import { pool } from "../db.js";
import { redis } from "../redis.js";
import {
    createDeviceFingerprint,
    getNetwork,
} from "./deviceTracker.js";

export interface TransferContext {
    userId: number;
    amount: number;
    recipient: string;
    ip: string;
    clientFingerprint: string;
    userAgent: string;
    now?: Date;
    db?: Pick<PoolClient, "query">;
}

export interface RiskReason {
    rule: string;
    points: number;
    description: string;
}

export type Decision = "allow" | "review" | "block";

export interface RiskResult {
    score: number;
    decision: Decision;
    reasons: RiskReason[];
}

export const THRESHOLDS = {
    REVIEW: 30,
    BLOCK: 70,
} as const;

// Оценка риска перевода по набору правил
export async function assessTransfer(
    ctx: TransferContext,
): Promise<RiskResult> {
    const now = ctx.now ?? new Date();
    const db: Pick<PoolClient, "query"> = ctx.db ?? pool;
    const reasons: RiskReason[] = [];

    const add = (
        rule: string,
        points: number,
        description: string,
    ): void => {
        reasons.push({ rule, points, description });
    };

    const fingerprint = createDeviceFingerprint(
        ctx.clientFingerprint,
        ctx.userAgent,
    );

    // Получение данных пользователя
    const userResult = await db.query(
        `SELECT email, balance, created_at
         FROM users
         WHERE id = $1`,
        [ctx.userId],
    );

    const user = userResult.rows[0] as {
        email: string;
        balance: string | number;
        created_at: Date | string;
    } | undefined;

    if (!user) {
        throw new Error("User not found");
    }

    const balance = Number(user.balance);
    const accountCreatedAt = new Date(user.created_at);

    // История выполненных переводов
    const historyResult = await db.query(
        `SELECT
            COUNT(*)::int AS count,
            COALESCE(AVG(amount), 0)::float AS average
         FROM transfers
         WHERE user_id = $1
           AND status = 'completed'`,
        [ctx.userId],
    );

    const history = historyResult.rows[0] as {
        count: number;
        average: number;
    };

    // Количество операций и разных получателей за последние 10 минут
    const velocityResult = await db.query(
        `SELECT
            COUNT(*)::int AS count,
            COUNT(DISTINCT recipient)::int AS distinct_recipients
         FROM transfers
         WHERE user_id = $1
           AND created_at >= $2::timestamptz - INTERVAL '10 minutes'`,
        [ctx.userId, now],
    );

    const velocity = velocityResult.rows[0] as {
        count: number;
        distinct_recipients: number;
    };

    // Проверка устройства
    const deviceResult = await db.query(
        `SELECT
            first_seen,
            EXISTS (
                SELECT 1
                FROM devices older
                WHERE older.user_id = current_device.user_id
                  AND older.first_seen < current_device.first_seen
            ) AS has_older_device
         FROM devices current_device
         WHERE user_id = $1
           AND fingerprint = $2
         LIMIT 1`,
        [ctx.userId, fingerprint],
    );

    const device = deviceResult.rows[0] as {
        first_seen: Date | string;
        has_older_device: boolean;
    } | undefined;

    // Проверка подсети последнего входа
    const currentNetwork = getNetwork(ctx.ip);
    const lastLoginNetwork = await redis.get(
        `user:network:${ctx.userId}`,
    );

    // Проверка получателя
    const recipientResult = await db.query(
        `SELECT EXISTS (
            SELECT 1
            FROM transfers
            WHERE user_id = $1
              AND recipient = $2
              AND status = 'completed'
        ) AS known`,
        [ctx.userId, ctx.recipient],
    );

    const recipientKnown = Boolean(
        recipientResult.rows[0]?.known,
    );

    // Неудачные попытки входа за последний час
    const failuresResult = await db.query(
        `SELECT COUNT(*)::int AS count
         FROM security_events
         WHERE email = $1
           AND type = 'LOGIN_FAILED'
           AND created_at >= $2::timestamptz - INTERVAL '1 hour'`,
        [user.email, now],
    );

    const failures = Number(
        failuresResult.rows[0]?.count ?? 0,
    );

    // AMOUNT_ANOMALY: сумма превышает среднюю более чем в 5 раз
    if (
        history.count >= 3 &&
        history.average > 0 &&
        ctx.amount > history.average * 5
    ) {
        add(
            "AMOUNT_ANOMALY",
            30,
            `Сумма в ${(ctx.amount / history.average).toFixed(1)} раза больше средней`,
        );
    }

    // LARGE_FIRST_TRANSFERS: крупный перевод при небольшой истории
    if (
        history.count < 3 &&
        ctx.amount > 20000
    ) {
        add(
            "LARGE_FIRST_TRANSFERS",
            20,
            "Крупный перевод при количестве выполненных операций менее трёх",
        );
    }

    // VELOCITY: не менее трёх предыдущих операций за 10 минут
    if (velocity.count >= 3) {
        add(
            "VELOCITY",
            25,
            `Операций за последние 10 минут: ${velocity.count}`,
        );
    }

    // UNKNOWN_DEVICE: с устройства ещё не выполнялся вход
    if (!device) {
        add(
            "UNKNOWN_DEVICE",
            25,
            "С этого устройства ранее не выполнялся вход",
        );
    }

    // NEW_DEVICE: устройство добавлено менее часа назад
    if (device) {
        const firstSeen = new Date(device.first_seen);
        const age = now.getTime() - firstSeen.getTime();

        if (
            age >= 0 &&
            age < 60 * 60 * 1000 &&
            device.has_older_device
        ) {
            add(
                "NEW_DEVICE",
                15,
                "Устройство добавлено менее часа назад, имеются более старые устройства",
            );
        }
    }

    // NEW_NETWORK: подсеть отличается от последнего входа
    if (
        currentNetwork !== null &&
        lastLoginNetwork !== null &&
        currentNetwork !== lastLoginNetwork
    ) {
        add(
            "NEW_NETWORK",
            10,
            `Новая подсеть: ${currentNetwork}, предыдущая: ${lastLoginNetwork}`,
        );
    }

    // NEW_RECIPIENT: новый получатель и сумма от 10 000 рублей
    if (
        !recipientKnown &&
        ctx.amount >= 10000
    ) {
        add(
            "NEW_RECIPIENT",
            15,
            "Перевод новому получателю на сумму от 10 000 ₽",
        );
    }

    // NEW_ACCOUNT: аккаунт создан менее суток назад
    const accountAge =
        now.getTime() - accountCreatedAt.getTime();

    if (
        accountAge >= 0 &&
        accountAge < 24 * 60 * 60 * 1000 &&
        ctx.amount >= 5000
    ) {
        add(
            "NEW_ACCOUNT",
            20,
            "Аккаунт создан менее 24 часов назад, сумма от 5 000 ₽",
        );
    }

    // DRAIN_BALANCE: перевод не менее 90% баланса
    if (
        balance > 0 &&
        ctx.amount >= balance * 0.9
    ) {
        add(
            "DRAIN_BALANCE",
            20,
            "Сумма перевода составляет не менее 90% баланса",
        );
    }

    // RECENT_LOGIN_FAILURES: не менее трёх неудачных входов
    if (failures >= 3) {
        add(
            "RECENT_LOGIN_FAILURES",
            15,
            `Неудачных попыток входа за последний час: ${failures}`,
        );
    }

    // NIGHT_TIME: время с 00:00 до 05:00
    const hour = now.getHours();

    if (hour >= 0 && hour < 5) {
        add(
            "NIGHT_TIME",
            5,
            "Перевод выполняется в период с 00:00 до 05:00",
        );
    }

    // ROUND_AMOUNT: собственное правило для круглых сумм
    if (ctx.amount > 0 && ctx.amount % 10000 === 0) {
        add(
            "ROUND_AMOUNT",
            5,
            "Сумма перевода кратна 10 000 ₽",
        );
    }

    // MULTIPLE_RECIPIENTS: собственное правило для разных получателей
    if (velocity.distinct_recipients >= 3) {
        add(
            "MULTIPLE_RECIPIENTS",
            15,
            `Разных получателей за последние 10 минут: ${velocity.distinct_recipients}`,
        );
    }

    // Ограничение итоговой оценки
    const score = Math.min(
        100,
        reasons.reduce((sum, reason) => sum + reason.points, 0),
    );

    const decision: Decision =
        score >= THRESHOLDS.BLOCK
            ? "block"
            : score >= THRESHOLDS.REVIEW
                ? "review"
                : "allow";

    return {
        score,
        decision,
        reasons,
    };
}
