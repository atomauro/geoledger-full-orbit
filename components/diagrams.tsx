/** SVG architecture and flow diagrams for the protocol docs, styled with the GeoLedger gold palette. */

const GOLD = "var(--diagram-gold)";

function Node({
  x,
  y,
  w = 190,
  h = 64,
  title,
  sub,
  accent = false,
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  title: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={12} fill={accent ? "rgba(212,175,55,0.12)" : "var(--diagram-node)"} stroke={accent ? GOLD : "var(--diagram-border)"} strokeWidth={accent ? 1.5 : 1} />
      <text x={x + w / 2} y={y + (sub ? h / 2 - 4 : h / 2 + 5)} textAnchor="middle" fill="var(--foreground)" fontSize={14} fontWeight={600}>
        {title}
      </text>
      {sub && (
        <text x={x + w / 2} y={y + h / 2 + 15} textAnchor="middle" fill="var(--muted-foreground)" fontSize={13}>
          {sub}
        </text>
      )}
    </g>
  );
}

function Arrow({ d, label, lx, ly, dashed = false }: { d: string; label?: string; lx?: number; ly?: number; dashed?: boolean }) {
  return (
    <g>
      <path d={d} fill="none" stroke={GOLD} strokeOpacity={0.75} strokeWidth={1.5} strokeDasharray={dashed ? "5 4" : undefined} markerEnd="url(#arrowHead)" />
      {label && lx !== undefined && ly !== undefined && (
        <text x={lx} y={ly} textAnchor="middle" fill="var(--gold)" fontSize={13} fontFamily="var(--font-geist-mono), monospace">
          {label}
        </text>
      )}
    </g>
  );
}

function Defs() {
  return (
    <defs>
      <marker id="arrowHead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill={GOLD} />
      </marker>
    </defs>
  );
}

export function ArchitectureDiagram() {
  return (
    <div className="overflow-x-auto">
      <svg viewBox="0 0 960 560" role="img" aria-label="GeoLedger Protocol 30 architecture diagram" className="h-auto w-full min-w-[720px] font-sans">
        <Defs />
        {/* Inputs */}
        <Node x={40} y={20} w={250} title="3 × XAU/USD oracles" sub="signed quotes with timestamps" />
        <Node x={355} y={20} w={250} title="External PoR auditor" sub="audited reserve attestation" />
        <Node x={670} y={20} w={250} title="Vault operator / custodian" sub="RFID scan · custody · fulfillment" />

        <Arrow d="M165 84 V140" />
        <Arrow d="M480 84 V140" />
        <Arrow d="M795 84 V140" />

        {/* Reserve layer */}
        <Node x={40} y={142} w={250} h={78} title="ReserveGovernor" sub="price guard · PoR · RBAC · pause" accent />
        <Node x={355} y={142} w={250} h={78} title="RFID parcel custody" sub="Scanned → Assigned → Locked" />
        <Node x={670} y={142} w={250} h={78} title="Daily traceability root" sub="Vault Merkle root anchored" />
        <Arrow d="M355 181 H292" dashed />
        <Arrow d="M670 181 H607" dashed />

        <Arrow d="M165 220 V290" label="mint capacity · redemption allowed" lx={300} ly={260} />

        {/* Asset layer */}
        <Node x={40} y={292} w={250} h={78} title="GlgSacController" sub="SAC admin · AUTH_REQUIRED · mint" accent />
        <Node x={355} y={292} w={250} h={78} title="GLG Stellar Asset Contract" sub="1 GLG = 1 g fine gold · 7 decimals" />
        <Node x={670} y={292} w={250} h={78} title="Fee pool" sub="20 / 10 / 10 / 10 / 50 split" />
        <Arrow d="M290 331 H353" label="admin" lx={321} ly={322} />
        <Arrow d="M605 331 H668" label="transfer fee" lx={636} ly={322} />

        <Arrow d="M165 370 V440" label="lock GLG / burn on fulfillment" lx={300} ly={410} />

        {/* Redemption layer */}
        <Node x={40} y={442} w={250} h={78} title="RedemptionEscrow" sub="7-day timelock · receipt · refund" accent />
        <Node x={355} y={442} w={250} h={78} title="Holder wallet" sub="Passkey account or Wallets Kit" />
        <Node x={670} y={442} w={250} h={78} title="Cloudflare Worker" sub="Turnstile · rate limits · fee-bump" />
        <Arrow d="M355 481 H292" label="request" lx={323} ly={472} />
        <Arrow d="M670 481 H607" dashed />
        <Arrow d="M795 442 V372" dashed label="sponsored submit" lx={862} ly={410} />
      </svg>
    </div>
  );
}

export function ParcelLifecycleDiagram() {
  const steps = [
    { t: "Scanned", s: "RFID + evidence hash" },
    { t: "Assigned", s: "custodian confirms" },
    { t: "Locked", s: "backs GLG supply" },
    { t: "In redemption", s: "escrow opened" },
    { t: "Delivered", s: "burn + handover" },
  ];
  return (
    <div className="overflow-x-auto">
      <svg viewBox="0 0 960 130" role="img" aria-label="Gold parcel lifecycle" className="h-auto w-full min-w-[720px] font-sans">
        <Defs />
        {steps.map((st, i) => {
          const x = 10 + i * 192;
          return (
            <g key={st.t}>
              <Node x={x} y={30} w={166} h={70} title={st.t} sub={st.s} accent={st.t === "Locked"} />
              {i < steps.length - 1 && <Arrow d={`M${x + 166} 65 H${x + 190}`} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function RedemptionFlowDiagram() {
  return (
    <svg viewBox="0 0 600 330" role="img" aria-label="Redemption escrow flow" className="mx-auto h-auto w-full max-w-[600px] font-sans">
      <Defs />
      <Node x={10} y={130} w={170} h={70} title="Holder requests" sub="request_redemption" />
      <Node x={215} y={130} w={180} h={70} title="GLG locked in escrow" sub="price guard healthy" accent />
      <Node x={430} y={16} w={160} h={70} title="Vault fulfills" sub="receipt · GLG burned" />
      <Node x={430} y={130} w={160} h={70} title="Holder cancels" sub="GLG returned" />
      <Node x={430} y={244} w={160} h={70} title="7-day timelock" sub="full refund" />
      <Arrow d="M180 165 H213" />
      <Arrow d="M395 150 C415 150 412 51 428 51" />
      <Arrow d="M395 165 H428" />
      <Arrow d="M395 180 C415 180 412 279 428 279" />
      <text x={404} y={92} fill={GOLD} fontSize={13} fontFamily="var(--font-geist-mono), monospace">fulfill</text>
      <text x={404} y={158} textAnchor="middle" fill={GOLD} fontSize={13} fontFamily="var(--font-geist-mono), monospace">cancel</text>
      <text x={404} y={246} fill={GOLD} fontSize={13} fontFamily="var(--font-geist-mono), monospace">refund</text>
    </svg>
  );
}

export function FeeSplitDiagram() {
  const parts = [
    { label: "Holders", pct: 20, color: "var(--fee-holders)", note: "GLG holders" },
    { label: "Velocity", pct: 10, color: "var(--gold)", note: "Transfer activity" },
    { label: "Producers", pct: 10, color: "var(--fee-producers)", note: "Gold producers" },
    { label: "Merchants", pct: 10, color: "var(--fee-merchants)", note: "Merchant partners" },
    { label: "Operations", pct: 50, color: "var(--fee-operations-muted)", note: "Protocol operations" },
  ];
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-text-secondary">Each managed P2P transfer fee is accounted exactly across five buckets.</p>
      <div className="flex h-4 w-full overflow-hidden rounded-full border border-border/80" role="img" aria-label="Fee split: holders 20%, velocity 10%, producers 10%, merchants 10%, operations 50%">
        {parts.map((p) => (
          <div key={p.label} style={{ width: `${p.pct}%`, background: p.color }} />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {parts.map((p) => (
          <li key={p.label} className="rounded-xl border border-border/80 bg-background/40 p-4">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="whitespace-nowrap text-sm font-semibold text-foreground">{p.label}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-gold-bright">{p.pct}%</p>
            <p className="mt-1 text-sm text-text-secondary">{p.note}</p>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-relaxed text-text-secondary">
        Integer accounting conserves the collected total, including micro-fees (Bresenham remainder distribution).
      </p>
    </div>
  );
}

export function SigningFlowDiagram() {
  const steps = [
    { t: "Browser", s: "Passkey or wallet" },
    { t: "Cloudflare Worker", s: "Turnstile · limits" },
    { t: "Unsigned XDR", s: "built server-side" },
    { t: "User signs", s: "keys never leave" },
    { t: "Fee-bump sponsor", s: "pays network fee" },
    { t: "Stellar Testnet", s: "Protocol 30" },
  ];
  return (
    <div className="overflow-x-auto">
      <svg viewBox="0 0 960 120" role="img" aria-label="Sponsored transaction signing flow" className="h-auto w-full min-w-[720px] font-sans">
        <Defs />
        {steps.map((st, i) => {
          const x = 8 + i * 160;
          return (
            <g key={st.t}>
              <Node x={x} y={26} w={138} h={66} title={st.t} sub={st.s} accent={i === 5} />
              {i < steps.length - 1 && <Arrow d={`M${x + 138} 59 H${x + 158}`} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
