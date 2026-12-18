// Тема оформления: выбор пользователя хранится в localStorage,
// без выбора используется системная настройка
export type Theme = "light" | "dark";

const STORAGE_KEY = "fg.theme";

function readStored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function getInitialTheme(): Theme {
  return (
    readStored() ??
    (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
  );
}

export function getCurrentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function applyTheme(theme: Theme, persist = false): void {
  document.documentElement.dataset.theme = theme;

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Хранилище недоступно — тема просто не запомнится
    }
  }
}
