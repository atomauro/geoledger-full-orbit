"use client";

import { ComplianceFlagBadge } from "./compliance-flag";

import { useState } from "react";
import { sileo } from "sileo";
import { copyToast } from "./transaction-toast";
import { Check, Copy, ExternalLink, FileText } from "lucide-react";
import { ACCOUNTS, CONTRACTS, CUSTOM_DOMAIN, GLG_ISSUER, REPO_URL, explorer } from "@/lib/deployment";
import { ExplorerLink, KeyValue, Panel, Pill } from "./ui";
import { GlgTokenLogo } from "./brand/GlgTokenLogo";
import { StellarLogo } from "./brand/StellarLogo";

const RAW_PATH = "/.well-known/stellar.toml";

const accounts = [
  { label: "GLG issuer", id: GLG_ISSUER },
  { label: "Treasury", id: ACCOUNTS.treasury },
  { label: "Fee pool", id: ACCOUNTS.fee_pool },
  { label: "Fee-bump sponsor", id: ACCOUNTS.sponsor },
];

/** Human-readable SEP-1 inspector. The raw file stays available at /.well-known/stellar.toml for wallets and explorers. */
export function StellarTomlInspector({ raw, compact = false }: { raw: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      copyToast("stellar.toml copied");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      sileo.error({ title: "Unable to copy metadata", description: "Open the raw TOML file and copy its contents manually." });
    }
  };

  return (
    <div id={compact ? undefined : "stellar-toml"} className="scroll-mt-28">
      <Panel
        icon={FileText}
        eyebrow="SEP-1"
        title="stellar.toml Inspector"
        description="Public issuer metadata that Stellar wallets and explorers read to identify GLG"
        action={
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <Pill tone="ok" dot>Valid SEP-1 · text/plain</Pill>
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy TOML"}
            </button>
            <a
              href={RAW_PATH}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 font-mono text-xs text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground"
            >
              Open raw TOML <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        }
      >
        <div className="mb-5 flex flex-wrap items-center gap-4 rounded-xl border border-gold/30 bg-gradient-to-r from-gold/[0.10] to-transparent p-4">
          <GlgTokenLogo className="h-16 w-16" />
          <div className="min-w-0 flex-1 basis-40">
            <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-foreground">GeoLedger Gold <Pill tone="gold">GLG</Pill></p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Each GLG represents one gram of fine physical gold.</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-3 py-1.5 text-sm text-foreground">
            <StellarLogo className="h-4 w-4" />Stellar Testnet
          </span>
        </div>
        <div className="grid min-w-0 gap-5 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gold">Organization</p>
            <dl>
              <KeyValue label="Name">GeoLedger</KeyValue>
              <KeyValue label="Home domain">{CUSTOM_DOMAIN}</KeyValue>
              <KeyValue label="Source">
                <a className="text-sm text-gold [overflow-wrap:anywhere] hover:underline" href={REPO_URL} target="_blank" rel="noreferrer">github.com/atomauro/geoledger-full-orbit</a>
              </KeyValue>
              <KeyValue label="Network"><span className="inline-flex items-center justify-end gap-2"><StellarLogo className="h-4 w-4" />Test SDF Network ; September 2015</span></KeyValue>
              <KeyValue label="Horizon">horizon-testnet.stellar.org</KeyValue>
            </dl>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Institutional RWA gold protocol on Stellar. 1 GLG = 1 gram of fine gold, backed by locked, RFID-traced gold.
            </p>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gold">Currency · GLG</p>
            <dl>
              <KeyValue label="Name">GeoLedger Gold</KeyValue>
              <KeyValue label="Code"><span className="inline-flex items-center gap-2"><GlgTokenLogo className="h-4 w-4" />GLG</span></KeyValue>
              <KeyValue label="Token image"><a href="/glg-token.png" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-gold hover:underline"><GlgTokenLogo className="h-5 w-5" />glg-token.png · 256 × 256</a></KeyValue>
              <KeyValue label="Issuer"><ExplorerLink href={explorer.account(GLG_ISSUER)}>{GLG_ISSUER.slice(0, 8)}…{GLG_ISSUER.slice(-6)}</ExplorerLink></KeyValue>
              <KeyValue label="SAC contract"><ExplorerLink href={explorer.contract(CONTRACTS.glgSac)}>{CONTRACTS.glgSac.slice(0, 8)}…{CONTRACTS.glgSac.slice(-6)}</ExplorerLink></KeyValue>
              <KeyValue label="Display decimals">7</KeyValue>
              <KeyValue label="Anchor">Commodity · gram of fine gold</KeyValue>
              <KeyValue label="Status">test</KeyValue>
            </dl>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Issued on Stellar Testnet. <ComplianceFlagBadge flag="AUTH_REQUIRED" />: holder trustlines are authorized by the issuer.
            </p>
          </div>
        </div>

        <div className="mt-5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gold">Listed accounts</p>
          <div className="grid gap-2 md:grid-cols-2">
            {accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-background/40 px-3 py-2 text-xs">
                <span className="font-medium text-muted-foreground">{a.label}</span>
                <ExplorerLink href={explorer.account(a.id)}>{a.id.slice(0, 8)}…{a.id.slice(-6)}</ExplorerLink>
              </div>
            ))}
          </div>
        </div>

        <details className="mt-5 rounded-xl border border-border/80 bg-input-surface">
          <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground">Show raw TOML</summary>
          <pre className="overflow-x-auto border-t border-border/60 px-4 py-3 font-mono text-xs leading-relaxed text-foreground/90">{raw}</pre>
        </details>
      </Panel>
    </div>
  );
}
