"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { LOCALES, LOCALE_META } from "@/lib/i18n";
import { useI18n } from "@/components/locale-provider";

/** Institutional language switcher: compact globe + code trigger with an accessible listbox menu. */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { locale, setLocale, m } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    const selected = rootRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    selected?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const moveFocus = (delta: number) => {
    const options = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const index = options.indexOf(document.activeElement as HTMLElement);
    const next = options[(index + delta + options.length) % options.length];
    next?.focus();
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${m.common.chooseLanguage}: ${LOCALE_META[locale].native}`}
        title={m.common.language}
        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2 text-xs font-semibold text-foreground transition-colors hover:border-gold/50 hover:bg-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-gold max-lg:h-11 max-lg:px-2.5"
      >
        <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-gold" />
        <span className="hidden min-[400px]:inline" lang={LOCALE_META[locale].htmlLang}>{LOCALE_META[locale].short}</span>
        <ChevronDown aria-hidden="true" className={`hidden h-3.5 w-3.5 text-muted-foreground transition-transform min-[400px]:block ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul
          id={menuId}
          role="listbox"
          aria-label={m.common.chooseLanguage}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              moveFocus(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              moveFocus(-1);
            }
          }}
          className="absolute end-0 top-full z-50 mt-2 w-44 overflow-hidden rounded-xl border border-[var(--pop-border)] bg-popover p-1 text-popover-foreground shadow-[var(--pop-shadow)]"
        >
          {LOCALES.map((code) => {
            const meta = LOCALE_META[code];
            const selected = code === locale;
            return (
              <li key={code} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  lang={meta.htmlLang}
                  dir={meta.dir}
                  onClick={() => {
                    setLocale(code);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-sm transition-colors hover:bg-gold/10 focus:outline-none focus-visible:bg-gold/10 ${
                    selected ? "font-semibold text-gold" : "text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-9 shrink-0 font-mono text-xs text-muted-foreground" dir="ltr">{meta.short}</span>
                    <span>{meta.native}</span>
                  </span>
                  {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Inline language choices for the mobile bottom sheet. */
export function LanguageChoices({ onSelect }: { onSelect?: () => void }) {
  const { locale, setLocale, m } = useI18n();
  return (
    <div className="rounded-2xl bg-background/40 px-4 py-3">
      <p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
        <Globe aria-hidden="true" className="h-4 w-4 text-gold" />
        {m.common.language}
      </p>
      <div role="radiogroup" aria-label={m.common.chooseLanguage} className="grid grid-cols-5 gap-1.5">
        {LOCALES.map((code) => {
          const meta = LOCALE_META[code];
          const selected = code === locale;
          return (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={meta.native}
              lang={meta.htmlLang}
              onClick={() => {
                setLocale(code);
                onSelect?.();
              }}
              className={`flex min-h-11 min-w-0 items-center justify-center rounded-xl border px-1 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                selected ? "border-gold/50 bg-gold/15 text-gold" : "border-border bg-card text-foreground active:bg-muted"
              }`}
            >
              {meta.short}
            </button>
          );
        })}
      </div>
    </div>
  );
}
