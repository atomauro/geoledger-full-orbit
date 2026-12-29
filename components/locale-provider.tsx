"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  DEFAULT_LOCALE,
  LOCALE_META,
  LOCALE_STORAGE_KEY,
  getMessages,
  isLocale,
  parseLocale,
  readDocumentLocale,
  type Locale,
  type Messages,
} from "@/lib/i18n";

interface LocaleContextValue {
  locale: Locale;
  dir: "ltr" | "rtl";
  m: Messages;
  setLocale: (locale: Locale) => void;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);
const listeners = new Set<() => void>();

function applyLocale(locale: Locale) {
  const root = document.documentElement;
  root.lang = LOCALE_META[locale].htmlLang;
  root.dir = LOCALE_META[locale].dir;
  root.setAttribute("data-locale", locale);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function syncDocumentTitle(locale: Locale, pathname: string) {
  const m = getMessages(locale);
  if (pathname.startsWith("/terminal") || pathname.startsWith("/demo")) document.title = m.titles.terminal;
  else if (pathname.startsWith("/docs")) document.title = m.titles.docs;
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore<Locale>(subscribe, readDocumentLocale, () => DEFAULT_LOCALE);
  const pathname = usePathname();

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY || event.key === null) applyLocale(parseLocale(event.newValue));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    syncDocumentTitle(locale, pathname);
  }, [locale, pathname]);

  const setLocale = useCallback((next: Locale) => {
    if (!isLocale(next)) return;
    applyLocale(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // The selected language still applies when browser storage is unavailable.
    }
  }, []);

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, dir: LOCALE_META[locale].dir, m: getMessages(locale), setLocale }),
    [locale, setLocale],
  );
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useI18n(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("useI18n must be used within LocaleProvider");
  return context;
}
