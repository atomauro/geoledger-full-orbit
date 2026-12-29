"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { ThemeToggle } from "@/components/theme-provider";
import { GithubIcon } from "@/components/brand/GithubIcon";
import { ConnectionStatusPopover } from "@/components/connection-popover";
import { REPO_URL } from "@/lib/deployment";
import { useI18n } from "@/components/locale-provider";
import { LanguageSwitcher } from "@/components/language-switcher";

const nav = [
  { href: "/", key: "dashboard" },
  { href: "/terminal", key: "terminal" },
  { href: "/docs", key: "docs" },
] as const;

export function BrandLogo({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <>
      <Image
        src="/Imagotipo_negro.svg"
        alt="GeoLedger"
        width={size}
        height={size}
        priority
        unoptimized
        className={`shrink-0 object-contain dark:hidden ${className}`}
        style={{ width: "auto", height: size }}
      />
      <Image
        src="/Imagotipo_dorado.svg"
        alt="GeoLedger"
        width={size}
        height={size}
        priority
        unoptimized
        className={`hidden shrink-0 object-contain dark:block ${className}`}
        style={{ width: "auto", height: size }}
      />
    </>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const { m } = useI18n();
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-xl">
      <div className="mx-auto grid min-h-16 w-full max-w-7xl grid-cols-[minmax(0,1fr)_auto] py-2 md:py-0 items-center gap-2 px-3 min-[380px]:px-4 sm:gap-3 md:h-[4.5rem] md:px-6 lg:flex lg:justify-between">
        <Link href="/" className="flex min-w-0 items-center justify-start gap-2.5" aria-label={m.nav.home}>
          <BrandLogo size={36} className="md:!h-10" />
          <span className="flex flex-col leading-none">
            <span className="text-base font-semibold tracking-tight text-foreground lg:text-lg">
              Geo<span className="text-gold">Ledger</span>
            </span>
            <span className="mt-1 hidden whitespace-nowrap font-mono text-xs uppercase tracking-[0.06em] sm:tracking-[0.22em] text-gold dark:text-gold/80 lg:block">Full Orbit<span className="hidden min-[380px]:inline"> · Stellar</span></span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label={m.nav.primary}>
          {nav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative whitespace-nowrap rounded-full px-3 py-2 text-sm transition-colors xl:px-3.5 ${
                  active ? "border border-gold/35 bg-gold/10 font-semibold text-foreground" : "border border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.nav[item.key]}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center justify-end gap-1.5 sm:gap-2 md:gap-3">
          <ConnectionStatusPopover />
          <LanguageSwitcher />
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={m.nav.sourceOnGithub}
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:border-gold/40 hover:text-foreground md:flex"
          >
            <GithubIcon className="h-4 w-4" />
          </a>
          <ThemeToggle />
          <Link
            href="/terminal"
            aria-label={m.nav.openTerminal}
            className="gold-gradient-btn inline-flex h-9 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs font-semibold transition-opacity hover:opacity-90 sm:px-4 sm:text-sm"
          >
            <span className="min-[440px]:hidden">{m.nav.terminalShort}</span><span className="hidden min-[440px]:inline">{m.nav.openTerminal}</span>
            <ArrowUpRight aria-hidden="true" className="hidden h-3.5 w-3.5 min-[440px]:block rtl:-scale-x-100" />
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const { m } = useI18n();
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-8 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between md:px-6">
        <div className="flex items-center gap-3">
          <BrandLogo size={28} />
          <div>
            <p className="text-sm font-semibold text-foreground">
              Geo<span className="text-gold">Ledger</span> <span className="font-normal text-muted-foreground">Full Orbit</span>
            </p>
            <p>{m.footer.tagline}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-2">
            <a
              href="https://atomauro.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-gold"
            >
              <Image src="/atomauro-logo.png" alt="" width={18} height={18} unoptimized className="h-[18px] w-[18px] rounded-full object-contain" />
              {m.footer.madeBy}
            </a>
            <a
              href="https://www.linkedin.com/in/mauricio-henao%E2%9A%9B%EF%B8%8F-844915146/"
              target="_blank"
              rel="noreferrer"
              aria-label={m.footer.linkedin}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-gold"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 fill-current">
                <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
              </svg>
            </a>
          </span>
          <a className="hover:text-gold" href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
          <Link className="hover:text-gold" href="/docs#stellar-toml">stellar.toml</Link>
          <a className="hover:text-gold" href="/api/health">{m.footer.apiHealth}</a>
          <Link className="hover:text-gold" href="/terminal">{m.nav.terminal}</Link>
          <Link className="hover:text-gold" href="/docs">{m.footer.docs}</Link>
        </div>
      </div>
    </footer>
  );
}
