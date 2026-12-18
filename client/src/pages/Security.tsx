import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { api, ApiError } from "../api";
import { useAuth } from "../context/auth-context";
import { ShieldIcon } from "../components/Icons";

interface SetupResponse {
  message: string;
  qrCode: string;
  secret: string;
}

interface EnableResponse {
  message: string;
}

export default function Security() {
  const navigate = useNavigate();
  const { user, refresh, logout } = useAuth();

  const [qrCode, setQrCode] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Создание QR-кода для настройки 2FA
  async function handleSetup() {
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const response = await api<SetupResponse>("/auth/2fa/setup", {
        method: "POST",
      });

      setQrCode(response.qrCode);
      setMessage(response.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Не удалось настроить двухфакторную аутентификацию.",
      );
    } finally {
      setLoading(false);
    }
  }

  // Подтверждение TOTP-кода и включение 2FA
  async function handleEnable(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const response = await api<EnableResponse>("/auth/2fa/enable", {
        method: "POST",
        body: { code },
      });

      setMessage(response.message);
      setQrCode(null);
      setCode("");

      await refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Не удалось включить двухфакторную аутентификацию.",
      );
    } finally {
      setLoading(false);
    }
  }

  // Выход из учётной записи
  async function handleLogout() {
    setError(null);
    setLoading(true);

    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Не удалось выйти из учётной записи.",
      );
    } finally {
      setLoading(false);
    }
  }

  const enabled = Boolean(user?.totp_enabled);

  return (
    <div className="page">
      <header className="page-head">
        <h1>Безопасность</h1>
        <p>Двухфакторная аутентификация (2FA) учётной записи</p>
      </header>

      {message && <p className="alert alert-success" role="status">{message}</p>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}

      <section className="card">
        <div className={`status-box ${enabled ? "is-on" : "is-off"}`}>
          <span className="status-icon">
            <ShieldIcon />
          </span>
          <div>
            <strong>{enabled ? "2FA включена" : "2FA не включена"}</strong>
            <p>
              {enabled
                ? "Учётная запись защищена: при входе и подозрительных переводах запрашивается код из приложения."
                : "Включите 2FA, чтобы подтверждать подозрительные переводы самостоятельно и защитить вход."}
            </p>
          </div>
        </div>

        {enabled ? (
          <div className="card-actions">
            <p className="muted">
              Чтобы проверить 2FA, выйдите и выполните вход повторно.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleLogout()}
              disabled={loading}
            >
              {loading ? "Выход..." : "Выйти из системы"}
            </button>
          </div>
        ) : !qrCode ? (
          <div className="card-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSetup()}
              disabled={loading}
            >
              {loading ? "Подготовка..." : "Настроить 2FA"}
            </button>
          </div>
        ) : (
          <div className="setup">
            <ol className="steps">
              <li>Откройте приложение-аутентификатор и отсканируйте QR-код.</li>
              <li>Введите шестизначный код, который покажет приложение.</li>
            </ol>

            <div className="setup-body">
              <div className="qr">
                <img src={qrCode} alt="QR-код для настройки 2FA" />
              </div>

              <form className="form" onSubmit={handleEnable}>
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
                    placeholder="000000"
                    value={code}
                    onChange={(e) =>
                      setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={loading || code.length !== 6}
                >
                  {loading ? "Проверка..." : "Включить 2FA"}
                </button>
              </form>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
