"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, FileText, LayoutDashboard, Terminal, X } from "lucide-react";
import { ThemeToggle } from "@/components/theme-provider";
import { GithubIcon } from "@/components/brand/GithubIcon";
import { REPO_URL } from "@/lib/deployment";
import { StellarTomlInspector } from "@/components/toml-inspector";
import { STELLAR_TOML } from "@/lib/stellar-toml";
import { useI18n } from "@/components/locale-provider";
import { LanguageChoices } from "@/components/language-switcher";

const dock = [
  { href: "/", key: "dashboard", icon: LayoutDashboard },
  { href: "/terminal", key: "terminalShort", icon: Terminal },
  { href: "/docs", key: "docsShort", icon: BookOpen },
] as const;

type Sheet = "menu" | "toml" | null;

/** Bottom-up sheet, matching the gold-app mobile drawer: rounded top, drag handle, dimmed backdrop. */
function BottomSheet({ open, onClose, title, closeLabel, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <div className={`lg:hidden ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-scrim backdrop-blur-sm transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fixed inset-x-0 bottom-0 z-[70] flex max-h-[92dvh] flex-col rounded-t-[1.75rem] border border-b-0 border-gold/20 bg-sheet shadow-[var(--sheet-shadow)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          open ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-12 shrink-0 rounded-full bg-muted-foreground/35" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3">
          <p className="text-base font-semibold tracking-tight text-foreground">{title}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-background/60 text-muted-foreground active:scale-90"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="geo-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">{children}</div>
      </div>
    </div>
  );
}

function MenuDots({ open }: { open: boolean }) {
  return (
    <span className="grid grid-cols-2 gap-[3px]" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`h-[5px] w-[5px] rounded-full transition-colors ${open ? "bg-gold" : "bg-current"}`} />
      ))}
    </span>
  );
}

/** Mobile-first navigation ported from gold-app: floating bottom dock plus bottom-up sheets. */
export function MobileDock() {
  const pathname = usePathname();
  const { m } = useI18n();
  const [state, setState] = useState<{ sheet: Sheet; path: string }>({ sheet: null, path: pathname });
  // A sheet opened on another route is treated as closed after navigation.
  const sheet = state.path === pathname ? state.sheet : null;
  const setSheet = (next: Sheet) => setState({ sheet: next, path: pathname });

  const row =
    "flex min-h-12 w-full items-center gap-3 rounded-2xl bg-background/40 px-4 py-2.5 text-start text-[15px] text-foreground transition-colors active:bg-muted";

  return (
    <>
      <div className="geo-safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 lg:hidden">
        <div className="pointer-events-auto mx-auto flex max-w-md items-center gap-1.5 rounded-full border border-gold/20 bg-dock p-1.5 shadow-[var(--dock-shadow)] backdrop-blur-xl">
          <nav aria-label={m.nav.primaryMobile} className="flex flex-1 items-center gap-1">
            {dock.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition-[background-color,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                    active ? "bg-primary text-primary-foreground shadow-md shadow-gold/25" : "text-muted-foreground active:bg-muted"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="max-w-full truncate px-1 text-sm font-semibold leading-none">{m.nav[item.key]}</span>
                </Link>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => setSheet("menu")}
            aria-label={m.nav.openMenu}
            aria-haspopup="dialog"
            aria-expanded={sheet === "menu"}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/10 text-foreground transition-transform active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <MenuDots open={sheet === "menu"} />
          </button>
        </div>
      </div>

      <BottomSheet open={sheet === "menu"} onClose={() => setSheet(null)} title="GeoLedger" closeLabel={m.common.close}>
        <p className="-mt-1 mb-3 px-1 text-sm text-muted-foreground">{m.nav.menuSubtitle}</p>
        <ul className="space-y-2">
          {dock.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className={row} onClick={() => setSheet(null)}>
                <item.icon className="h-4 w-4 shrink-0 text-gold" />
                {item.key === "terminalShort" ? m.nav.terminal : item.key === "docsShort" ? m.nav.docs : m.nav.dashboard}
              </Link>
            </li>
          ))}
          <li>
            <button type="button" className={row} onClick={() => setSheet("toml")}>
              <FileText className="h-4 w-4 shrink-0 text-gold" />
              {m.nav.tomlInspector}
            </button>
          </li>
          <li>
            <LanguageChoices />
          </li>
          <li>
            <ThemeToggle variant="menu" className={row} />
          </li>
          <li>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className={row}>
              <GithubIcon className="h-4 w-4 shrink-0 text-gold" />
              {m.nav.sourceOnGithub}
            </a>
          </li>
        </ul>
      </BottomSheet>

      <BottomSheet open={sheet === "toml"} onClose={() => setSheet(null)} title="SEP-1 stellar.toml" closeLabel={m.common.close}>
        <StellarTomlInspector raw={STELLAR_TOML} compact />
      </BottomSheet>
    </>
  );
}
