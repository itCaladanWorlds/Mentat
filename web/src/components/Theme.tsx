/* Light, dark or the system's: chosen in Settings, kept in this browser, applied as soon as the app starts. */
import { useEffect, useState } from 'react';

export function useStoredTheme() {
  useEffect(() => {
    try {
      const t = localStorage.getItem('mentat-theme');
      if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    } catch {
      /* private window */
    }
  }, []);
}

type Theme = 'system' | 'light' | 'dark';
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const t = localStorage.getItem('mentat-theme');
      return t === 'light' || t === 'dark' ? t : 'system';
    } catch {
      return 'system';
    }
  });
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
    try {
      if (theme === 'system') localStorage.removeItem('mentat-theme');
      else localStorage.setItem('mentat-theme', theme);
    } catch {
      /* private window: the choice lasts for this visit only */
    }
  }, [theme]);
  return (
    <label className="flex items-center gap-3 text-sm text-ink2">
      Theme
      <select
        value={theme}
        onChange={(e) => setTheme(e.target.value as Theme)}
        className="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-ink"
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
