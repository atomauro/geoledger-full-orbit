"use client";

import { ComplianceFlagBadge } from "@/components/compliance-flag";
import {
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
import { DefiRiskShield } from "@/components/defi-risk-shield";
import { IotCustodyBridge } from "@/components/iot-custody-dialog";
import { StellarLogo } from "@/components/brand/StellarLogo";
import { UsdcLogo } from "@/components/brand/UsdcLogo";
import { GlgTokenLogo } from "@/components/brand/GlgTokenLogo";
import { StellarTomlInspector } from "@/components/toml-inspector";
import { STELLAR_TOML } from "@/lib/stellar-toml";
import { ACCOUNTS, CONTRACTS, CUSTOM_DOMAIN, GLG_ISSUER, REPO_URL, TRANSACTIONS, WASM_HASHES, explorer } from "@/lib/deployment";
import { shortId } from "@/lib/format";
import { ExplorerLink, KeyValue, Panel, Pill } from "@/components/ui";
import { ArchitectureComparison } from "@/components/protocol-positioning";
import { useI18n } from "@/components/locale-provider";
import { translateStep } from "@/lib/i18n";

const contracts = [
  {
    name: "ReserveGovernor",
    pkg: "reserve-governor",
    id: CONTRACTS.reserveGovernor,
    wasm: WASM_HASHES.reserveGovernor,
    text: 0,
  },
  {
    name: "GlgSacController",
    pkg: "glg-sac-controller",
    id: CONTRACTS.glgSacController,
    wasm: WASM_HASHES.glgSacController,
    text: 1,
  },
  {
    name: "RedemptionEscrow",
    pkg: "redemption-escrow",
    id: CONTRACTS.redemptionEscrow,
    wasm: WASM_HASHES.redemptionEscrow,
    text: 2,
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

export function DocsContent() {
  const { m, locale } = useI18n();
  const d = m.docs;
  return (
    <div className="space-y-6 md:space-y-8">
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle text-foreground">
              <StellarLogo className="h-5 w-5" />
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-bold leading-tight">{d.headerTitle}</p>
              <p className="text-sm leading-snug text-muted-foreground">{m.common.network}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a href="#stellar-toml" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-mono text-xs text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground">
              <StellarLogo className="h-3.5 w-3.5" />
              stellar.toml
            </a>
            <IotCustodyBridge />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Pill tone="gold" icon={Blocks}>{d.pillActive}</Pill>
          <Pill tone="ok" icon={CheckCircle2}>{d.pillVerified}</Pill>
          <Pill tone="neutral">{d.pillTrace}</Pill>
          <Pill tone="neutral">Protocol 30</Pill>
        </div>

        <h1 className="mt-4 max-w-4xl text-2xl font-bold tracking-tight sm:text-4xl">
          {d.title}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          {d.introBefore}<strong className="font-semibold text-foreground"><GlgTokenLogo className="me-1.5 h-4 w-4" />{d.introStrong}</strong>{" "}
          {d.introAfter.split(/(\{governor\}|\{controller\}|\{escrow\})/).map((part, i) => part === "{governor}" ? <code key={i} className="font-mono text-xs">ReserveGovernor</code> : part === "{controller}" ? <code key={i} className="font-mono text-xs">GlgSacController</code> : part === "{escrow}" ? <code key={i} className="font-mono text-xs">RedemptionEscrow</code> : <span key={i}>{part}</span>)}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Feature icon={Lock} title={d.features[0].title}>
            {d.features[0].body}
          </Feature>
          <Feature icon={ShieldCheck} title={d.features[1].title}>
            {d.features[1].body}
          </Feature>
          <Feature icon={Coins} title={d.features[2].title}>
            {d.features[2].body}
          </Feature>
        </div>
      </section>

      <ArchitectureComparison />

      <DocsLiveTelemetry />

      <DefiRiskShield />

      <Panel icon={Workflow} eyebrow={d.archEyebrow} title={d.archTitle} description={d.archDesc}>
        <ArchitectureDiagram />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        {contracts.map((c) => (
          <Panel key={c.id} icon={FileCode2} eyebrow={d.contractEyebrow} title={c.name} description={c.pkg}>
            <p className="text-sm leading-relaxed text-muted-foreground">{d.contracts[c.text].split(/(USDC)/).map((part, i) => part === "USDC" ? <span key={i} className="whitespace-nowrap"><UsdcLogo className="me-1 h-4 w-4" />USDC</span> : part)}</p>
            <dl className="mt-4">
              <KeyValue label={d.contract}><ExplorerLink href={explorer.contract(c.id)}>{shortId(c.id, 8, 6)}</ExplorerLink></KeyValue>
              <KeyValue label="WASM SHA-256"><span className="font-mono text-xs" title={c.wasm}>{shortId(c.wasm, 8, 6)}</span></KeyValue>
            </dl>
          </Panel>
        ))}
      </div>

      <Panel icon={Route} eyebrow={d.custodyEyebrow} title={d.lifecycleTitle} description={d.lifecycleDesc}>
        <ParcelLifecycleDiagram />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel icon={Split} eyebrow={d.economicsEyebrow} title={d.feeSplitTitle}>
          <FeeSplitDiagram />
        </Panel>
        <Panel icon={Timer} eyebrow={d.redemptionEyebrow} title={d.escrowFlowTitle}>
          <RedemptionFlowDiagram />
          <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
              <GlgTokenLogo className="h-8 w-8" />
              <div><p className="text-sm font-semibold text-foreground">{m.redemptions.physical}</p><p className="mt-1 text-sm text-muted-foreground">{d.physicalNote}</p></div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
              <UsdcLogo className="h-8 w-8" />
              <div><p className="text-sm font-semibold text-foreground">{m.redemptions.usdc}</p><p className="mt-1 text-sm text-muted-foreground">{d.usdcNote}</p></div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel icon={Globe} eyebrow={d.txEyebrow} title={d.signingTitle} description={d.signingDesc}>
        <SigningFlowDiagram />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow={d.assetEyebrow} title={d.assetTitle} action={<GlgTokenLogo className="h-8 w-8" />}>
          <dl>
            <KeyValue label={d.networkLabel}><span className="inline-flex items-center justify-end gap-2"><StellarLogo className="h-4 w-4" />{m.common.network}</span></KeyValue>
            <KeyValue label={d.unit}><span className="inline-flex items-center justify-end gap-2"><GlgTokenLogo className="h-4 w-4" />{d.unitValue}</span></KeyValue>
            <KeyValue label={d.issuer}><ExplorerLink href={explorer.account(GLG_ISSUER)}>{shortId(GLG_ISSUER, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label={d.issuerFlags}><span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1"><ComplianceFlagBadge flag="AUTH_REQUIRED" /><span aria-hidden="true">·</span><ComplianceFlagBadge flag="AUTH_REVOCABLE" /><span aria-hidden="true">·</span><ComplianceFlagBadge flag="AUTH_CLAWBACK_ENABLED" label="CLAWBACK" /></span></KeyValue>
            <KeyValue label="SAC"><ExplorerLink href={explorer.contract(CONTRACTS.glgSac)}>{shortId(CONTRACTS.glgSac, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label={d.treasury}><ExplorerLink href={explorer.account(ACCOUNTS.treasury)}>{shortId(ACCOUNTS.treasury, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label={d.feePool}><ExplorerLink href={explorer.account(ACCOUNTS.fee_pool)}>{shortId(ACCOUNTS.fee_pool, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label={d.sponsor}><ExplorerLink href={explorer.account(ACCOUNTS.sponsor)}>{shortId(ACCOUNTS.sponsor, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label={d.homeDomain}>{CUSTOM_DOMAIN}</KeyValue>
          </dl>
        </Panel>

        <Panel eyebrow={d.standardsEyebrow} title={d.standardsTitle} action={<StellarLogo className="h-5 w-5 text-foreground" />}>
          <div className="space-y-2.5">
            {SEPS.map((row, index) => (
              <a key={row.std} href={row.href} target={row.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background/40 p-3 text-xs transition-colors hover:border-gold/40">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-foreground">{row.std}</span>
                    <span className="rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold">{d.seps[index].scope}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d.seps[index].usage}</p>
                </div>
                <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground rtl:-scale-x-100" />
              </a>
            ))}
          </div>
        </Panel>
      </div>

      <Panel icon={ShieldCheck} eyebrow={d.securityEyebrow} title={d.auditTitle}>
        <ul className="grid gap-2.5 text-sm text-muted-foreground md:grid-cols-2">
          <li><strong className="font-semibold text-foreground">{d.audit[0].label}</strong> {d.audit[0].body.split("{code}")[0]}<code className="font-mono text-gold">require_auth</code>{d.audit[0].body.split("{code}")[1]}</li>
          <li><strong className="font-semibold text-foreground">{d.audit[1].label}</strong> {d.audit[1].body}</li>
          <li><strong className="font-semibold text-foreground">{d.audit[2].label}</strong> {d.audit[2].body}</li>
          <li><strong className="font-semibold text-foreground">{d.audit[3].label}</strong> {d.audit[3].body}</li>
          <li><strong className="font-semibold text-foreground">{d.audit[4].label}</strong> {d.audit[4].body}</li>
          <li><strong className="font-semibold text-foreground">{d.audit[5].label}</strong> {d.audit[5].body}</li>
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">
          {d.auditFull} <a className="text-gold hover:underline" href={REPO_URL + "/blob/main/SECURITY_AUDIT.md"} target="_blank" rel="noreferrer">SECURITY_AUDIT.md ↗</a>.
        </p>
      </Panel>

      <StellarTomlInspector raw={STELLAR_TOML} />

      <Panel eyebrow={d.verificationEyebrow} title={d.keyTxTitle} description={<span className="inline-flex items-center gap-2"><StellarLogo className="h-4 w-4 text-foreground" />{d.keyTxDesc}</span>}>
        <ul className="divide-y divide-border/60">
          {highlights.map((t) => (
            <li key={t.hash} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-3 text-sm">
              <span className="min-w-0 text-foreground/90 first-letter:uppercase">{translateStep(locale, t.step)}</span>
              <ExplorerLink href={explorer.tx(t.hash)}>{shortId(t.hash, 10, 8)}</ExplorerLink>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel eyebrow={d.scopeEyebrow} title={d.scopeTitle}>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li>{d.scope[0]}</li>
          <li>{d.scope[1]}</li>
          <li>{d.scope[2]}</li>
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
