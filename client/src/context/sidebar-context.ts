import { createContext, useContext } from "react";

export interface SidebarState {
  // Боковая панель свёрнута на широком экране
  collapsed: boolean;
  // Выдвижная панель открыта на мобильном устройстве
  mobileOpen: boolean;
  toggle: () => void;
  closeMobile: () => void;
}

export const SidebarContext = createContext<SidebarState | null>(null);

export function useSidebar(): SidebarState {
  const ctx = useContext(SidebarContext);
  if (!ctx) {
    throw new Error("useSidebar должен использоваться внутри SidebarProvider");
  }
  return ctx;
}
