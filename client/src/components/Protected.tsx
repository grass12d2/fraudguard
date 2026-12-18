import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/auth-context";

interface ProtectedProps {
  children: React.ReactNode;
}

export default function Protected({ children }: ProtectedProps) {
  const { user, loading, error, sessionExpired, refresh } = useAuth();
  const location = useLocation();

  if (loading) {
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