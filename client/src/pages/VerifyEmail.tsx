import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import AuthHeader from "../components/AuthHeader";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  const sent = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || sent.current) return;

    sent.current = true;

    api<{ message: string }>("/auth/verify-email", {
      body: { token },
    })
      .then((res) => setMessage(res.message))
      .catch((err) => {
        setError(
          err instanceof ApiError
            ? err.message
            : "Сервер недоступен"
        );
      });
  }, [token]);

  const displayError = !token
    ? "Ссылка недействительна"
    : error;

  return (
    <main className="auth-page">
      <section className="auth-card">
        <AuthHeader title="Подтверждение почты" />

        <div className="stack">
          {!message && !displayError && (
            <p className="alert alert-info">Проверка ссылки...</p>
          )}

          {message && <p className="alert alert-success" role="status">{message}</p>}

          {displayError && (
            <p className="alert alert-error" role="alert">{displayError}</p>
          )}

          {(message || displayError) && (
            <Link className="btn btn-primary btn-block" to="/login">
              Перейти ко входу
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
