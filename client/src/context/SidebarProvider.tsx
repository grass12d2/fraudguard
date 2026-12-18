import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { SidebarContext } from "./sidebar-context";

// Ширина, ниже которой панель становится выдвижной (совпадает с App.css)
const MOBILE_QUERY = "(max-width: 768px)";
const STORAGE_KEY = "fg.sidebar.collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggle = useCallback(() => {
    if (window.matchMedia(MOBILE_QUERY).matches) {
      setMobileOpen((v) => !v);
      return;
    }
    setCollapsed((v) => {
      const next = !v;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // хранилище недоступно — состояние живёт только в памяти
      }
      return next;
    });
  }, []);

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  // Закрытие выдвижной панели клавишей Esc и при переходе на широкий экран
  useEffect(() => {
    if (!mobileOpen) return;

    const media = window.matchMedia(MOBILE_QUERY);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    const onMedia = (e: MediaQueryListEvent) => {
      if (!e.matches) setMobileOpen(false);
    };

    document.addEventListener("keydown", onKey);
    media.addEventListener("change", onMedia);
    // Блокируем прокрутку страницы под открытой панелью
    document.body.classList.add("no-scroll");

    return () => {
      document.removeEventListener("keydown", onKey);
      media.removeEventListener("change", onMedia);
      document.body.classList.remove("no-scroll");
    };
  }, [mobileOpen]);

  const value = useMemo(
    () => ({ collapsed, mobileOpen, toggle, closeMobile }),
    [collapsed, mobileOpen, toggle, closeMobile],
  );

  return (
    <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>
  );
}
