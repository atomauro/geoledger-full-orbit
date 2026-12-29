import type { Metadata } from "next";
import Link from "next/link";
import { ACCOUNTS, CONTRACTS, CUSTOM_DOMAIN, GLG_ISSUER, REPO_URL, TRANSACTIONS, WASM_HASHES, explorer } from "@/lib/deployment";
import { shortId } from "@/lib/format";
import { Badge, ExplorerLink, KeyValue, Panel } from "@/components/ui";

export const metadata: Metadata = { title: "Protocol Docs" };

const contracts = [
  {
    name: "Reserve Governor",
    id: CONTRACTS.reserveGovernor,
    wasm: WASM_HASHES.reserveGovernor,
    text: "Tracks the gold parcel lifecycle from scan to vault lock, anchors daily traceability roots, records external Proof-of-Reserves attestations, and runs the multi-oracle XAU/USD price guard.",
  },
  {
    name: "GLG SAC Controller",
    id: CONTRACTS.glgSacController,
    wasm: WASM_HASHES.glgSacController,
    text: "Administers the GLG Stellar Asset Contract. It mints only within the reserve cap, executes managed P2P transfers, and accounts transfer fees across five pools: holders 20%, velocity 10%, producers 10%, merchants 10%, operations 50%.",
  },
  {
    name: "Redemption Escrow",
    id: CONTRACTS.redemptionEscrow,
    wasm: WASM_HASHES.redemptionEscrow,
    text: "Locks a holder's GLG for physical delivery or USDC settlement. The vault operator fulfills with a receipt hash and the escrowed GLG is burned. If the timelock expires first, the holder reclaims 100% of the GLG.",
  },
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

const diagram = [
  "  Oracles (3x XAU/USD)        External auditor (PoR)        Vault operator / custodian",
  "           |                          |                              |",
  "           v                          v                              v",
  "   +-------------------+     +-------------------+          +-------------------+",
  "   | Reserve Governor  |<--->|  RFID parcel      |          | Daily trace root  |",
  "   | price guard + PoR |     |  custody state    |          | anchored on-chain |",
  "   +---------+---------+     +-------------------+          +-------------------+",
  "             | mint capacity / redemption allowed",
  "             v",
  "   +-------------------+   managed P2P + fee   +-------------------+",
  "   | GLG SAC Controller|---------------------->| Fee pool          |",
  "   | SAC admin for GLG |                       | 20/10/10/10/50    |",
  "   +---------+---------+                       +-------------------+",
  "             | escrow / burn",
  "             v",
  "   +-------------------+   lock GLG    +-------------------+",
  "   | Redemption Escrow |<--------------| Holder wallet     |",
  "   | timelock + refund |               | Passkey or kit    |",
  "   +-------------------+               +-------------------+",
  "",
  "   Browser -> Cloudflare Worker (Turnstile, rate limits, origin checks)",
  "           -> builds unsigned XDR -> user signs -> fee-bump sponsor -> Stellar Testnet",
].join("\n");

export default function DocsPage() {
  return (
    <div className="space-y-6">
      <section className="panel relative overflow-hidden p-6 sm:p-10">
        <div className="grid-bg pointer-events-none absolute inset-0" />
        <div className="relative">
          <Badge>Stellar Testnet (Protocol 30)</Badge>
          <h1 className="mt-4 font-display text-4xl font-semibold sm:text-5xl">Protocol Documentation</h1>
          <p className="mt-3 max-w-3xl text-muted">
            GeoLedger Full Orbit is an institutional real-world asset protocol for physical gold. One GLG represents one gram of fine
            gold, and circulating supply can never exceed the pure gold locked in custody.
          </p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm">
            <a className="text-gold-bright hover:underline" href={REPO_URL} target="_blank" rel="noreferrer">Source on GitHub ↗</a>
            <a className="text-gold-bright hover:underline" href="/.well-known/stellar.toml">stellar.toml ↗</a>
            <Link className="text-gold-bright hover:underline" href="/demo">Judge Playground →</Link>
          </div>
        </div>
      </section>

      <Panel eyebrow="Architecture" title="How the protocol fits together">
        <pre className="overflow-x-auto rounded-xl border hairline bg-black/40 p-4 font-mono text-[11px] leading-relaxed text-ivory/90 sm:text-xs">{diagram}</pre>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        {contracts.map((c) => (
          <Panel key={c.id} eyebrow="Soroban contract" title={c.name}>
            <p className="text-sm leading-relaxed text-muted">{c.text}</p>
            <dl className="mt-4">
              <KeyValue label="Contract"><ExplorerLink href={explorer.contract(c.id)}>{shortId(c.id, 8, 6)}</ExplorerLink></KeyValue>
              <KeyValue label="WASM SHA-256"><span className="font-mono text-[11px]" title={c.wasm}>{shortId(c.wasm, 8, 6)}</span></KeyValue>
            </dl>
          </Panel>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow="Asset" title="GLG on Stellar Testnet">
          <dl>
            <KeyValue label="Network">Stellar Testnet (Protocol 30)</KeyValue>
            <KeyValue label="Unit">1 GLG = 1 gram of fine gold</KeyValue>
            <KeyValue label="Issuer"><ExplorerLink href={explorer.account(GLG_ISSUER)}>{shortId(GLG_ISSUER, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Issuer flags">AUTH_REQUIRED · AUTH_REVOCABLE · CLAWBACK</KeyValue>
            <KeyValue label="SAC"><ExplorerLink href={explorer.contract(CONTRACTS.glgSac)}>{shortId(CONTRACTS.glgSac, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Treasury"><ExplorerLink href={explorer.account(ACCOUNTS.treasury)}>{shortId(ACCOUNTS.treasury, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Fee pool"><ExplorerLink href={explorer.account(ACCOUNTS.fee_pool)}>{shortId(ACCOUNTS.fee_pool, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Fee-bump sponsor"><ExplorerLink href={explorer.account(ACCOUNTS.sponsor)}>{shortId(ACCOUNTS.sponsor, 8, 6)}</ExplorerLink></KeyValue>
            <KeyValue label="Home domain">{CUSTOM_DOMAIN}</KeyValue>
          </dl>
        </Panel>

        <Panel eyebrow="Security" title="Audit summary">
          <ul className="space-y-2.5 text-sm text-muted">
            <li>Authorization: every privileged entry point calls <code className="font-mono text-gold-bright">require_auth</code> on the admin, operator, oracle, or holder.</li>
            <li>Arithmetic: amounts use checked arithmetic and explicit overflow errors; fee accounting conserves the collected total.</li>
            <li>Oracle safety: median of fresh quotes, minimum quorum, staleness window, and deviation threshold trip the circuit breaker.</li>
            <li>Escrow safety: redemption GLG stays locked until fulfillment burns it or the timelock refunds the holder in full.</li>
            <li>Web tier: Cloudflare Turnstile, per-IP rate limits, per-address faucet caps, strict origin checks, and security headers.</li>
            <li>Secrets: Testnet signing keys live only as encrypted Cloudflare Worker secrets and are never committed.</li>
          </ul>
          <p className="mt-4 text-xs text-muted">
            Full details are in <a className="text-gold-bright hover:underline" href={REPO_URL + "/blob/main/SECURITY_AUDIT.md"} target="_blank" rel="noreferrer">SECURITY_AUDIT.md ↗</a>.
          </p>
        </Panel>
      </div>

      <Panel eyebrow="Verification" title="Key Testnet transactions">
        <ul className="divide-y divide-gold/10">
          {highlights.map((t) => (
            <li key={t.hash} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-ivory/90">{t.step.replace(/_/g, " ")}</span>
              <ExplorerLink href={explorer.tx(t.hash)}>{shortId(t.hash, 10, 8)}</ExplorerLink>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel eyebrow="Scope" title="What is live and what is Testnet">
        <ul className="space-y-2 text-sm text-muted">
          <li>Live on-chain: contract state, oracle quotes, fee accounting, escrow records, trustlines, transfers, and redemptions shown in this app are read from or written to Stellar Testnet.</li>
          <li>Testnet demonstration: the pilot parcel, oracle operators, auditor, and vault operator are protocol-operated Testnet accounts. No real gold custody or fiat settlement is performed on Testnet.</li>
          <li>Passkey demo wallet: the browser enrolls a WebAuthn passkey to confirm signatures, while the Testnet signing key is an ephemeral Ed25519 keypair kept in session storage.</li>
        </ul>
      </Panel>
    </div>
  );
}
