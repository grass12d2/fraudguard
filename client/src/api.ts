
import { getDeviceId } from "./fingerprint";

export class ApiError extends Error {
    constructor(
        public status: number,
        message: string,
        public body: unknown
    ) {
        super(message);
    }
}

// Событие истечения сессии: AuthProvider сбрасывает пользователя
export const SESSION_EXPIRED_EVENT = "fg:session-expired";

// Эндпоинты, где 401 означает неверные данные, а не истёкшую сессию
const AUTH_ENTRY_PATHS = ["/auth/login", "/auth/register", "/auth/verify-email", "/auth/me"];

export async function api<T>(
    path: string,
    options: { method?: string; body?: unknown } = {}
): Promise<T> {
    const res = await fetch(`/api${path}`, {
        method: options.method ?? (options.body ? "POST" : "GET"),
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            "X-Device-Id": await getDeviceId(),
        },
        body:
            options.body !== undefined
                ? JSON.stringify(options.body)
                : undefined,
    });

    const data = (await res.json().catch(() => ({}))) as T & {
        error?: string;
    };

    if (
        res.status === 401 &&
        !AUTH_ENTRY_PATHS.some((entry) => path.startsWith(entry))
    ) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }

    if (!res.ok) {
        throw new ApiError(
            res.status,
            data.error ?? `Ошибка ${res.status}`,
            data
        );
    }

    return data;
}
