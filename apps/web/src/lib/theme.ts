export type Theme = "light" | "dark";

const STORAGE_KEY = "predictor.theme";

/** No stored value = "follow the OS," handled entirely by the
 * prefers-color-scheme media query in styles.css — this only returns a
 * value once the user has explicitly picked one via the toggle. */
export function getStoredTheme(): Theme | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === "light" || raw === "dark" ? raw : null;
}

export function getResolvedTheme(): Theme {
  const stored = getStoredTheme();
  if (stored) return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme: Theme | null): void {
  if (theme) {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

export function setTheme(theme: Theme): void {
  localStorage.setItem(STORAGE_KEY, theme);
  applyTheme(theme);
}

/** Call once on app mount to apply any previously-chosen theme before first paint. */
export function initTheme(): void {
  applyTheme(getStoredTheme());
}
