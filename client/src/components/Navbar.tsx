import { useState } from "react";
import { NavLink } from "react-router-dom";

import { useAuth } from "../context/auth-context";
import { useSidebar } from "../context/sidebar-context";
import AccountMenu from "./AccountMenu";
import { ShieldIcon } from "./Icons";
import ThemeToggle from "./ThemeToggle";

export default function Navbar() {
  const { user, loading } = useAuth();
  const { collapsed, mobileOpen, toggle } = useSidebar();

  const [error, setError] = useState<string | null>(null);

  const linkClass = (extra = "") => ({ isActive }: { isActive: boolean }) =>
    `btn btn-sm ${extra}${isActive ? " is-active" : ""}`;

  return (
    <header className="navbar">
      <div className="navbar-inner">
        {user && !loading && (
          <button
            type="button"
            className={`navbar-menu${mobileOpen ? " is-open" : ""}`}
            onClick={toggle}
            aria-label="Меню"
            aria-controls="app-sidebar"
            aria-expanded={mobileOpen || !collapsed}
            title="Показать или скрыть меню"
          >
            <span />
            <span />
            <span />
          </button>
        )}

        <NavLink to={user ? "/transfers" : "/register"} className="navbar-brand">
          <span className="brand-mark">
            <ShieldIcon />
          </span>
          <span className="navbar-brand-text">FraudGuard</span>
        </NavLink>

        <div className="navbar-end">
          {!loading && !user && (
            <nav className="navbar-nav" aria-label="Основная навигация">
              <NavLink to="/login" className={linkClass("btn-ghost")}>
                Войти
              </NavLink>
              <NavLink to="/register" className={linkClass("btn-primary")}>
                Регистрация
              </NavLink>
            </nav>
          )}

          {user && !loading && (
            <AccountMenu
              email={user.email}
              role={user.role}
              onError={setError}
            />
          )}

          <ThemeToggle />
        </div>
      </div>

      {error && (
        <div className="alert alert-error navbar-error" role="alert">
          {error}
        </div>
      )}
    </header>
  );
}
