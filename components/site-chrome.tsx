import Link from "next/link";
import { REPO_URL } from "@/lib/deployment";

const nav = [
  { href: "/", label: "Dashboard" },
  { href: "/demo", label: "Judge Playground" },
  { href: "/docs", label: "Protocol Docs" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b hairline bg-obsidian/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-3" aria-label="GeoLedger Full Orbit home">
          <span className="grid h-9 w-9 place-items-center rounded-lg border border-gold/40 bg-gradient-to-br from-gold/30 to-gold-deep/10 font-display text-lg font-bold text-gold-bright">
            G
          </span>
          <span className="leading-tight">
            <span className="block font-display text-xl font-semibold tracking-wide text-ivory">GeoLedger</span>
            <span className="block text-[10px] uppercase tracking-[0.28em] text-gold">Full Orbit</span>
          </span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {nav.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-full px-4 py-2 text-sm text-muted transition hover:bg-white/5 hover:text-ivory">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 rounded-full border border-emerald/30 bg-emerald/10 px-3 py-1 text-xs text-emerald sm:inline-flex">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald" />
            Stellar Testnet (Protocol 30)
          </span>
          <Link href="/demo" className="rounded-full bg-gradient-to-r from-gold-bright to-gold px-4 py-2 text-sm font-semibold text-black shadow-[0_0_30px_-8px_rgba(212,175,90,0.8)] transition hover:brightness-110">
            Launch demo
          </Link>
        </div>
      </div>
      <nav className="flex items-center justify-center gap-1 border-t hairline px-4 py-2 md:hidden" aria-label="Primary mobile">
        {nav.map((item) => (
          <Link key={item.href} href={item.href} className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-ivory">
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t hairline">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-8 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <p>GeoLedger Full Orbit · Built for Stellar Hacks: Full Orbit · Stellar Testnet (Protocol 30)</p>
        <div className="flex flex-wrap gap-4">
          <a className="hover:text-gold" href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
          <a className="hover:text-gold" href="/.well-known/stellar.toml">stellar.toml</a>
          <a className="hover:text-gold" href="/api/health">API health</a>
          <Link className="hover:text-gold" href="/docs">Docs</Link>
        </div>
      </div>
    </footer>
  );
}
