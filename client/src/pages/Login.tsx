import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { api, ApiError } from "../api";
import { useAuth } from "../context/auth-context";
import AuthHeader from "../components/AuthHeader";
import PasswordInput from "../components/PasswordInput";

interface LoginResponse {
  message?: string;
  mfaRequired?: boolean;
  mfaToken?: string;
  user?: {
    id: number;
    email: string;
    role: string;
  };
}

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { refresh } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isMfaStep = mfaToken !== null;

  const routeState = location.state as {
    from?: { pathname?: string };
    expired?: boolean;
  } | null;

  const redirectTo = routeState?.from?.pathname ?? "/transfers";
  const expired = Boolean(routeState?.expired);

  async function onLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setError(null);
    setLoading(true);

    try {
      const response = await api<LoginResponse>("/auth/login", {
        method: "POST",
        body: {
          email: email.trim(),
          password,
        },
      });

      if (response.mfaRequired && response.mfaToken) {
        setMfaToken(response.mfaToken);
        setCode("");
        return;
      }

      await refresh();
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Сервер недоступен. Попробуйте позже.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function onVerifyTotp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!mfaToken) {
      setError("Сессия двухфакторной аутентификации отсутствует.");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      await api<LoginResponse>("/auth/login/totp", {
        method: "POST",
        body: {
          mfaToken,
          code,
        },
      });

      await refresh();
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Сервер недоступен. Попробуйте позже.",
      );
    } finally {
      setLoading(false);
    }
  }

  function backToLogin() {
    setMfaToken(null);
    setCode("");
    setError(null);
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        {!isMfaStep ? (
          <>
            <AuthHeader
              title="Вход в систему"
              subtitle="Войдите, чтобы управлять переводами"
            />

            <form className="form" onSubmit={onLogin}>
              <div className="field">
                <label className="field-label" htmlFor="email">
                  Электронная почта
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="name@example.com"
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="password">
                  Пароль
                </label>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Введите пароль"
                  required
                />
              </div>

              {expired && !error && (
                <p className="alert alert-info" role="status">
                  Сессия истекла. Войдите снова, чтобы продолжить.
                </p>
              )}

              {error && <p className="alert alert-error" role="alert">{error}</p>}

              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={loading || !email.trim() || !password}
              >
                {loading ? "Вход..." : "Войти"}
              </button>
            </form>

            <p className="auth-footer">
              Нет аккаунта? <Link to="/register">Зарегистрироваться</Link>
            </p>
          </>
        ) : (
          <>
            <AuthHeader
              title="Подтверждение входа"
              subtitle="Введите шестизначный код из приложения-аутентификатора"
            />

            <form className="form" onSubmit={onVerifyTotp}>
              <div className="field">
                <label className="field-label" htmlFor="totp-code">
                  Код подтверждения
                </label>
                <input
                  id="totp-code"
                  className="input input-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="000000"
                  autoFocus
                  required
                />
              </div>

              {error && <p className="alert alert-error" role="alert">{error}</p>}

              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={loading || code.length !== 6}
              >
                {loading ? "Проверка..." : "Подтвердить"}
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-block"
                onClick={backToLogin}
                disabled={loading}
              >
                Вернуться ко входу
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
