import { useState } from "react";

import { applyTheme, getCurrentTheme, type Theme } from "../theme";
import { MoonIcon, SunIcon } from "./Icons";

// Кнопка переключения светлой и тёмной темы
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(getCurrentTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const label = next === "light" ? "Включить светлую тему" : "Включить тёмную тему";

  function handleClick() {
    applyTheme(next, true);
    setTheme(next);
  }

  return (
    <button
      type="button"
      className="icon-btn theme-toggle"
      onClick={handleClick}
      aria-label={label}
      title={label}
    >
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
