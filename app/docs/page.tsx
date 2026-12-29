import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Blocks,
  CheckCircle2,
  Coins,
  FileCode2,
  Globe,
  Lock,
  Route,
  ShieldCheck,
  Split,
  Timer,
  Workflow,
} from "lucide-react";
import { ArchitectureDiagram, FeeSplitDiagram, ParcelLifecycleDiagram, RedemptionFlowDiagram, SigningFlowDiagram } from "@/components/diagrams";
import { DocsLiveTelemetry } from "@/components/docs-live";
import { GithubIcon } from "@/components/brand/GithubIcon";
import { StellarLogo } from "@/components/brand/StellarLogo";
import { UsdcLogo } from "@/components/brand/UsdcLogo";
import { GlgTokenLogo } from "@/components/brand/GlgTokenLogo";
import { StellarTomlInspector } from "@/components/toml-inspector";
import { STELLAR_TOML } from "@/lib/stellar-toml";
import { ACCOUNTS, CONTRACTS, CUSTOM_DOMAIN, GLG_ISSUER, REPO_URL, TRANSACTIONS, WASM_HASHES, explorer } from "@/lib/deployment";
import { shortId } from "@/lib/format";
import { ExplorerLink, KeyValue, Panel, Pill } from "@/components/ui";

export const metadata: Metadata = {
  title: "Protocol Docs",
  description: "GeoLedger Full Orbit architecture, live Protocol 30 contracts, Proof-of-Reserve invariants, diagrams, and verification on Stellar Testnet.",
};

const contracts = [
  {
    name: "ReserveGovernor",
    pkg: "reserve-governor",
    id: CONTRACTS.reserveGovernor,
    wasm: WASM_HASHES.reserveGovernor,
    text: "Tracks the gold parcel lifecycle from scan to vault lock, anchors daily vault traceability roots, records external Proof-of-Reserves attestations, and runs the multi-oracle XAU/USD price guard with quorum, staleness, and deviation checks.",
  },
  {
    name: "GlgSacController",
    pkg: "glg-sac-controller",
    id: CONTRACTS.glgSacController,
    wasm: WASM_HASHES.glgSacController,
    text: "Administers the GLG Stellar Asset Contract. It mints only within the reserve cap, executes managed P2P transfers, and accounts transfer fees across five pools: holders 20%, velocity 10%, producers 10%, merchants 10%, operations 50%.",
  },
  {
    name: "RedemptionEscrow",
    pkg: "redemption-escrow",
    id: CONTRACTS.redemptionEscrow,
    wasm: WASM_HASHES.redemptionEscrow,
    text: "Locks a holder's GLG for physical delivery or USDC settlement. The vault operator fulfills with a receipt hash and the escrowed GLG is burned. If the 7-day timelock expires first, the holder reclaims 100% of the GLG.",
  },
];

const SEPS = [
  { std: "SEP-0001", scope: "Active · Public TOML", usage: "Asset metadata, issuer flags, home_domain linkage, and Soroban contract registry.", href: "#stellar-toml" },
  { std: "SEP-0041 / SAC", scope: "Active · Testnet", usage: "GLG classic asset wrapped in its Stellar Asset Contract for transfers, escrow, and Soroban calls.", href: explorer.contract(CONTRACTS.glgSac) },
  { std: "SEP-0057", scope: "Active · Testnet", usage: "Regulated issuer controls: AUTH_REQUIRED, AUTH_REVOCABLE, and AUTH_CLAWBACK_ENABLED enforced through GlgSacController.", href: explorer.asset() },
  { std: "Protocol 30", scope: "Active · Testnet", usage: "Soroban contracts compiled with soroban-sdk 30 and deployed on Stellar Testnet Protocol 30.", href: explorer.contract(CONTRACTS.reserveGovernor) },
  { std: "Fee-bump", scope: "Active · Sponsored", usage: "User-signed transactions are wrapped in a fee-bump by the sponsor account, so passkey accounts need no XLM for fees.", href: explorer.account(ACCOUNTS.sponsor) },
];

const highlights = TRANSACTIONS.filter((t) =>
  [
    "governor_lock_pilot_parcel",
    "governor_anchor_traceability_root_co",
    "governor_attest_external_por",
    "controller_mint_500g_to_treasury",
    "demo_user_managed_p2p_transfer_10g_to_merchant",
    "demo_user_request_redemption_20g_fulfilled",
    "vault_operator_fulfill_redemption_1",
    "demo_user_request_redemption_5g_open",
  ].includes(t.step),
);

export default function DocsPage() {
  return (
    <div className="space-y-6 md:space-y-8">
      <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-white/[0.04] text-foreground">
              <StellarLogo className="h-5 w-5" />
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-bold leading-tight">Protocol documentation</p>
              <p className="text-sm leading-snug text-muted-foreground">Stellar Testnet · Protocol 30</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a href="#stellar-toml" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-mono text-xs text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground">
              <StellarLogo className="h-3.5 w-3.5" />
              stellar.toml
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground">
              <GithubIcon className="h-3.5 w-3.5" /> Source repo
            </a>
            <Link href="/terminal" className="gold-gradient-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90">
              Gold Terminal <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-2">
          <Pill tone="gold" icon={Blocks}>Institutional Gold RWA</Pill>
          <Pill tone="ok" icon={CheckCircle2}>Testnet End-to-End Verified</Pill>
          <Pill tone="neutral">Vault Traceability</Pill>
          <Pill tone="neutral">Protocol 30</Pill>
        </div>

        <h1 className="mt-4 max-w-4xl text-2xl font-bold tracking-tight sm:text-4xl">
          Verified Gold Liquidity &amp; On-Chain Proof-of-Reserve on Stellar
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          GeoLedger digitizes RFID-traced physical gold held in custody into <strong className="font-semibold text-foreground"><GlgTokenLogo className="mr-1.5 h-4 w-4" />GLG (1 GLG = 1 g fine physical gold)</strong>{" "}
          through native Soroban Proof-of-Reserve enforcement (<code className="font-mono text-xs">ReserveGovernor</code>), a regulated Stellar Asset
          Contract (<code className="font-mono text-xs">GlgSacController</code>), and a timelocked redemption escrow (<code className="font-mono text-xs">RedemptionEscrow</code>).
        </p>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Feature icon={Lock} title="Zero unbacked minting">
            Every GLG mint is checked against ReserveGovernor capacity: locked pure gold, capped by the external PoR attestation, must cover supply.
          </Feature>
          <Feature icon={ShieldCheck} title="Multi-oracle price guard">
            The median of three fresh XAU/USD quotes gates minting and redemptions. Lost quorum, stale quotes, or divergence trips the circuit breaker.
          </Feature>
          <Feature icon={Coins} title="Timelocked redemption">
            Redemption locks GLG in escrow. Fulfillment stores a receipt and burns the GLG; after 7 days the holder can reclaim it in full.
          </Feature>
        </div>
      </section>

      <DocsLiveTelemetry />

      <Panel icon={Workflow} eyebrow="Architecture" title="How the protocol fits together" description="Reserve governance, the regulated GLG asset, fee economics, redemption, and the sponsored signing path">
        <ArchitectureDiagram />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        {contracts.map((c) => (
          <Panel key={c.id} icon={FileCode2} eyebrow="Soroban contract" title={c.name} description={c.pkg}>
            <p className="text-sm leading-relaxed text-muted-foreground">{c.text.split(/(USDC)/).map((part, i) => part === "USDC" ? <span key={i} className="whitespace-nowrap"><UsdcLogo className="mr-1 h-4 w-4" />USDC</span> : part)}</p>
            <dl className="mt-4">
              <KeyValue label="Contract"><ExplorerLink href={explorer.contract(c.id)}>{shortId(c.id, 8, 6)}</ExplorerLink></KeyValue>
              <KeyValue label="WASM SHA-256"><span className="font-mono text-xs" title={c.wasm}>{shortId(c.wasm, 8, 6)}</span></KeyValue>
            </dl>
          </Panel>
        ))}
      </div>

      <Panel icon={Route} eyebrow="Custody" title="Gold parcel lifecycle" description="From the RFID scan in the vault to physical delivery">
        <ParcelLifecycleDiagram />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel icon={Split} eyebrow="Economics" title="5-way programmable fee split">
          <FeeSplitDiagram />
        </Panel>
        <Panel icon={Timer} eyebrow="Redemption" title="Redemption escrow flow">
          <RedemptionFlowDiagram />
          <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
              <GlgTokenLogo className="h-8 w-8" />
              <div><p className="text-sm font-semibold text-foreground">Physical delivery</p><p className="mt-1 text-sm text-muted-foreground">1 GLG = 1 g fine gold</p></div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
              <UsdcLogo className="h-8 w-8" />
              <div><p className="text-sm font-semibold text-foreground">USDC settlement</p><p className="mt-1 text-sm text-muted-foreground">Redeem GLG for digital dollars</p></div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel icon={Globe} eyebrow="Transactions" title="User-signed, fee-sponsored flow" description="Account holders sign every transaction themselves; the sponsor only pays the network fee">
        <SigningFlowDiagram />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow="Asset" title="GLG on Stellar Testnet" action={<GlgTokenLogo className="h-8 w-8" />}>
          <dl>
            <KeyValue label="Network"><span className="inline-flex items-center justify-end gap-2"><StellarLogo className="h-4 w-4" />Stellar Testnet (Protocol 30)</span></KeyValue>
            <KeyValue label="Unit"><span className="inline-flex items-center justify-end gap-2"><GlgTokenLogo className="h-4 w-4" />1 GLG = 1 gram of fine gold</span></KeyValue>
            <KeyValue label="Issuer"><ExplorerLink href={explorer.account(GLG_ISSUER)}>{shortId(GLG_ISSUER, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Issuer flags">AUTH_REQUIRED · AUTH_REVOCABLE · CLAWBACK</KeyValue>
            <KeyValue label="SAC"><ExplorerLink href={explorer.contract(CONTRACTS.glgSac)}>{shortId(CONTRACTS.glgSac, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Treasury"><ExplorerLink href={explorer.account(ACCOUNTS.treasury)}>{shortId(ACCOUNTS.treasury, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Fee pool"><ExplorerLink href={explorer.account(ACCOUNTS.fee_pool)}>{shortId(ACCOUNTS.fee_pool, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Fee-bump sponsor"><ExplorerLink href={explorer.account(ACCOUNTS.sponsor)}>{shortId(ACCOUNTS.sponsor, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Home domain">{CUSTOM_DOMAIN}</KeyValue>
          </dl>
        </Panel>

        <Panel eyebrow="Standards" title="Stellar ecosystem standards" action={<StellarLogo className="h-5 w-5 text-foreground" />}>
          <div className="space-y-2.5">
            {SEPS.map((row) => (
              <a key={row.std} href={row.href} target={row.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background/40 p-3 text-xs transition-colors hover:border-gold/40">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-foreground">{row.std}</span>
                    <span className="rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold">{row.scope}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{row.usage}</p>
                </div>
                <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </a>
            ))}
          </div>
        </Panel>
      </div>

      <Panel icon={ShieldCheck} eyebrow="Security" title="Audit summary">
        <ul className="grid gap-2.5 text-sm text-muted-foreground md:grid-cols-2">
          <li>Authorization: every privileged entry point calls <code className="font-mono text-gold">require_auth</code> on the admin, operator, oracle, or holder.</li>
          <li>Arithmetic: amounts use checked arithmetic and explicit overflow errors; fee accounting conserves the collected total.</li>
          <li>Oracle safety: median of fresh quotes, minimum quorum, staleness window, and deviation threshold trip the circuit breaker.</li>
          <li>Escrow safety: redemption GLG stays locked until fulfillment burns it or the timelock refunds the holder in full.</li>
          <li>Web tier: Cloudflare Turnstile, per-IP rate limits, per-address allocation caps, strict origin checks, and security headers.</li>
          <li>Secrets: Testnet signing keys live only as encrypted Cloudflare secrets and are never committed.</li>
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">
          Full details are in <a className="text-gold hover:underline" href={REPO_URL + "/blob/main/SECURITY_AUDIT.md"} target="_blank" rel="noreferrer">SECURITY_AUDIT.md ↗</a>.
        </p>
      </Panel>

      <StellarTomlInspector raw={STELLAR_TOML} />

      <Panel eyebrow="Verification" title="Key Testnet transactions" description={<span className="inline-flex items-center gap-2"><StellarLogo className="h-4 w-4 text-foreground" />Verify each transaction on Stellar Expert.</span>}>
        <ul className="divide-y divide-border/60">
          {highlights.map((t) => (
            <li key={t.hash} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-3 text-sm">
              <span className="min-w-0 text-foreground/90 first-letter:uppercase">{t.step.replace(/^demo_user_/, "holder_").replace(/_/g, " ")}</span>
              <ExplorerLink href={explorer.tx(t.hash)}>{shortId(t.hash, 10, 8)}</ExplorerLink>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel eyebrow="Scope" title="What is live and what is Testnet">
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li>Live on-chain: contract state, oracle quotes, fee accounting, escrow records, trustlines, transfers, and redemptions shown in this app are read from or written to Stellar Testnet.</li>
          <li>Testnet scope: the pilot parcel, oracle operators, auditor, and vault operator are protocol-operated Testnet accounts. No real gold custody or fiat settlement is performed on Testnet.</li>
          <li>Instant Passkey Account: the browser enrolls a WebAuthn passkey to confirm signatures, while the Testnet signing key is an ephemeral Ed25519 keypair kept in session storage.</li>
        </ul>
      </Panel>
    </div>
  );
}

function Feature({ icon: Icon, title, children }: { icon: typeof Lock; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-background/50 p-4">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gold">
        <Icon className="h-3.5 w-3.5" />
        {title}
      </p>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}
