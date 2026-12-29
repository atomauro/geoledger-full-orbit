"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { parseTheme, THEME_COLORS, THEME_STORAGE_KEY, type Theme } from "@/lib/theme";
import { useI18n } from "@/components/locale-provider";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const listeners = new Set<() => void>();

function readDocumentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");
  root.style.colorScheme = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute("content", THEME_COLORS[theme]);
  });
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore<Theme>(subscribe, readDocumentTheme, () => "light");

  useEffect(() => {
    applyTheme(readDocumentTheme());
    const syncThemeColor = () => {
      const color = THEME_COLORS[readDocumentTheme()];
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
        if (meta.getAttribute("content") !== color) meta.setAttribute("content", color);
      });
    };
    const observer = new MutationObserver(syncThemeColor);
    observer.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["content"] });
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        applyTheme(parseTheme(event.newValue));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      observer.disconnect();
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setTheme = useCallback((next: Theme) => {
    applyTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // The selected theme still applies when browser storage is unavailable.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(readDocumentTheme() === "dark" ? "light" : "dark");
  }, [setTheme]);

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}

export function ThemeToggle({ variant = "icon", className = "" }: { variant?: "icon" | "menu"; className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const { m } = useI18n();
  const label = theme === "dark" ? m.theme.toLight : m.theme.toDark;
  const icons = (
    <>
      <Sun aria-hidden="true" className="hidden h-[18px] w-[18px] shrink-0 text-gold dark:block" />
      <Moon aria-hidden="true" className="block h-[18px] w-[18px] shrink-0 text-gold dark:hidden" />
    </>
  );

  if (variant === "menu") {
    return (
      <button type="button" onClick={toggleTheme} aria-label={label} title={label} className={className}>
        {icons}
        <span className="flex-1">{m.theme.appearance}</span>
        <span aria-hidden="true" className="text-sm text-muted-foreground dark:hidden">{m.theme.light}</span>
        <span aria-hidden="true" className="hidden text-sm text-muted-foreground dark:inline">{m.theme.dark}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card transition-colors hover:border-gold/50 hover:bg-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-gold max-lg:h-11 max-lg:w-11 ${className}`}
    >
      {icons}
    </button>
  );
}
