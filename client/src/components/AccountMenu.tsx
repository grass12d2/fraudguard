import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "../context/auth-context";
import { ChevronDownIcon, LogoutIcon } from "./Icons";

type Props = {
  email: string;
  role: string;
  onError: (message: string) => void;
};

// Блок пользователя в верхней панели: по нажатию открывает меню с выходом
export default function AccountMenu({ email, role, onError }: Props) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  // Закрытие по клику вне меню и по Esc
  useEffect(() => {
    if (!open) return;

    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    firstItemRef.current?.focus();

    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleLogout() {
    setLoggingOut(true);

    try {
      await logout();
      setOpen(false);
      navigate("/login", { replace: true });
    } catch {
      onError("Не удалось выйти из системы.");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="account" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`account-trigger${open ? " is-open" : ""}`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="account-menu"
        title="Меню учётной записи"
      >
        <span className="avatar">{email.charAt(0).toUpperCase()}</span>
        <span className="navbar-user">
          <span className="navbar-user-email">{email}</span>
          <span className="navbar-user-role">{role}</span>
        </span>
        <ChevronDownIcon className="account-chevron" />
      </button>

      {open && (
        <div className="menu" id="account-menu" role="menu" aria-label="Учётная запись">
          <div className="menu-head">
            <span className="avatar avatar-lg">{email.charAt(0).toUpperCase()}</span>
            <div className="menu-head-text">
              <strong>{email}</strong>
              <span>{role}</span>
            </div>
          </div>

          <div className="menu-sep" role="separator" />

          <button
            type="button"
            ref={firstItemRef}
            role="menuitem"
            className="menu-item menu-item-danger"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
          >
            <LogoutIcon />
            {loggingOut ? "Выход..." : "Выйти"}
          </button>
        </div>
      )}
    </div>
  );
}
