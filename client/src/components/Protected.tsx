import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/auth-context";

interface ProtectedProps {
  children: React.ReactNode;
}

export default function Protected({ children }: ProtectedProps) {
  const { user, loading, error, sessionExpired, refresh } = useAuth();
  const location = useLocation();

  // Заглушка только при первой проверке сессии: при фоновом обновлении
  // (refresh после перевода или включения 2FA) страница не размонтируется
  // и не теряет своё состояние
  if (loading && !user) {
    return (
      <main className="auth-page">
        <p className="loading">Проверка сессии...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1 className="auth-title">Ошибка подключения</h1>

          <div className="stack">
            <p className="alert alert-error" role="alert">{error}</p>

            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => void refresh()}
            >
              Повторить
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location, expired: sessionExpired }}
      />
    );
  }

  return <>{children}</>;
}