import type { ReactNode } from "react";

import Sidebar from "./Sidebar";
import { useSidebar } from "../context/sidebar-context";

interface AppLayoutProps {
  children: ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const { collapsed, mobileOpen, closeMobile } = useSidebar();

  const classes = ["app-layout"];
  if (collapsed) classes.push("sidebar-collapsed");
  if (mobileOpen) classes.push("sidebar-open");

  return (
    <div className={classes.join(" ")}>
      <Sidebar />

      {/* Затемнение под выдвижной панелью (только на мобильных) */}
      <div
        className="sidebar-backdrop"
        onClick={closeMobile}
        aria-hidden="true"
      />

      <main className="app-layout-content">{children}</main>
    </div>
  );
}
