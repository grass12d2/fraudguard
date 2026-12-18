import { NavLink } from "react-router-dom";

import { useAuth } from "../context/auth-context";
import { useSidebar } from "../context/sidebar-context";
import { ChartIcon, ShieldIcon, TransferIcon } from "./Icons";

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `sidebar-link${isActive ? " is-active" : ""}`;

export default function Sidebar() {
  const { user } = useAuth();
  const { closeMobile } = useSidebar();

  return (
    <aside className="sidebar" id="app-sidebar">
      <span className="sidebar-title">Основное</span>

      <nav className="sidebar-nav" aria-label="Навигация приложения">
        <NavLink to="/transfers" className={linkClass} onClick={closeMobile}>
          <TransferIcon />
          <span>Переводы</span>
        </NavLink>

        <NavLink to="/security" className={linkClass} onClick={closeMobile}>
          <ShieldIcon />
          <span>Безопасность</span>
        </NavLink>

        {user?.role === "admin" && (
          <NavLink to="/admin" className={linkClass} onClick={closeMobile}>
            <ChartIcon />
            <span>Аналитик</span>
          </NavLink>
        )}
      </nav>

      <div className="sidebar-footer">
        <strong>FraudGuard</strong>
        <span>Антифрод-система</span>
      </div>
    </aside>
  );
}
