"use client";

import { useI18n } from "@/components/locale-provider";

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
  const { m } = useI18n();
  const d = m.diagrams;
  return (
    <div className="overflow-x-auto" dir="ltr">
      <svg viewBox="0 0 960 560" role="img" aria-label={d.archLabel} className="h-auto w-full min-w-[720px] font-sans">
        <Defs />
        {/* Inputs */}
        <Node x={40} y={20} w={250} title={d.oracles} sub={d.oraclesSub} />
        <Node x={355} y={20} w={250} title={d.auditor} sub={d.auditorSub} />
        <Node x={670} y={20} w={250} title={d.vaultOp} sub={d.vaultOpSub} />

        <Arrow d="M165 84 V140" />
        <Arrow d="M480 84 V140" />
        <Arrow d="M795 84 V140" />

        {/* Reserve layer */}
        <Node x={40} y={142} w={250} h={78} title="ReserveGovernor" sub={d.governorSub} accent />
        <Node x={355} y={142} w={250} h={78} title={d.custody} sub={d.custodySub} />
        <Node x={670} y={142} w={250} h={78} title={d.dailyRoot} sub={d.dailyRootSub} />
        <Arrow d="M355 181 H292" dashed />
        <Arrow d="M670 181 H607" dashed />

        <Arrow d="M165 220 V290" label={d.mintCapacity} lx={300} ly={260} />

        {/* Asset layer */}
        <Node x={40} y={292} w={250} h={78} title="GlgSacController" sub={d.controllerSub} accent />
        <Node x={355} y={292} w={250} h={78} title="GLG Stellar Asset Contract" sub={d.sacSub} />
        <Node x={670} y={292} w={250} h={78} title={d.feePool} sub={d.feePoolSub} />
        <Arrow d="M290 331 H353" label={d.admin} lx={321} ly={322} />
        <Arrow d="M605 331 H668" label={d.transferFee} lx={636} ly={322} />

        <Arrow d="M165 370 V440" label={d.lockBurn} lx={300} ly={410} />

        {/* Redemption layer */}
        <Node x={40} y={442} w={250} h={78} title="RedemptionEscrow" sub={d.escrowSub} accent />
        <Node x={355} y={442} w={250} h={78} title={d.holderWallet} sub={d.holderWalletSub} />
        <Node x={670} y={442} w={250} h={78} title="Cloudflare Worker" sub={d.workerSub} />
        <Arrow d="M355 481 H292" label={d.request} lx={323} ly={472} />
        <Arrow d="M670 481 H607" dashed />
        <Arrow d="M795 442 V372" dashed label={d.sponsoredSubmit} lx={862} ly={410} />
      </svg>
    </div>
  );
}

export function ParcelLifecycleDiagram() {
  const { m } = useI18n();
  const d = m.diagrams;
  const steps = d.lifecycle;
  return (
    <div className="overflow-x-auto" dir="ltr">
      <svg viewBox="0 0 960 130" role="img" aria-label={d.lifecycleLabel} className="h-auto w-full min-w-[720px] font-sans">
        <Defs />
        {steps.map((st, i) => {
          const x = 10 + i * 192;
          return (
            <g key={st.t}>
              <Node x={x} y={30} w={166} h={70} title={st.t} sub={st.s} accent={i === 2} />
              {i < steps.length - 1 && <Arrow d={`M${x + 166} 65 H${x + 190}`} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function RedemptionFlowDiagram() {
  const { m } = useI18n();
  const d = m.diagrams;
  return (
    <div dir="ltr">
    <svg viewBox="0 0 600 330" role="img" aria-label={d.redemptionLabel} className="mx-auto h-auto w-full max-w-[600px] font-sans">
      <Defs />
      <Node x={10} y={130} w={170} h={70} title={d.holderRequests} sub="request_redemption" />
      <Node x={215} y={130} w={180} h={70} title={d.lockedEscrow} sub={d.guardHealthy} accent />
      <Node x={430} y={16} w={160} h={70} title={d.vaultFulfills} sub={d.receiptBurned} />
      <Node x={430} y={130} w={160} h={70} title={d.holderCancels} sub={d.glgReturned} />
      <Node x={430} y={244} w={160} h={70} title={d.timelock} sub={d.fullRefund} />
      <Arrow d="M180 165 H213" />
      <Arrow d="M395 150 C415 150 412 51 428 51" />
      <Arrow d="M395 165 H428" />
      <Arrow d="M395 180 C415 180 412 279 428 279" />
      <text x={404} y={92} fill={GOLD} fontSize={13} fontFamily="var(--font-geist-mono), monospace">{d.fulfill}</text>
      <text x={404} y={158} textAnchor="middle" fill={GOLD} fontSize={13} fontFamily="var(--font-geist-mono), monospace">{d.cancel}</text>
      <text x={404} y={246} fill={GOLD} fontSize={13} fontFamily="var(--font-geist-mono), monospace">{d.refund}</text>
    </svg>
    </div>
  );
}

export function FeeSplitDiagram() {
  const { m } = useI18n();
  const d = m.diagrams;
  const parts = [
    { key: "holders", pct: 20, color: "var(--fee-holders)" },
    { key: "velocity", pct: 10, color: "var(--gold)" },
    { key: "producers", pct: 10, color: "var(--fee-producers)" },
    { key: "merchants", pct: 10, color: "var(--fee-merchants)" },
    { key: "operations", pct: 50, color: "var(--fee-operations-muted)" },
  ];
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-text-secondary">{d.feeIntro}</p>
      <div className="flex h-4 w-full overflow-hidden rounded-full border border-border/80" role="img" aria-label={d.feeAria}>
        {parts.map((p) => (
          <div key={p.key} style={{ width: `${p.pct}%`, background: p.color }} />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {parts.map((p) => (
          <li key={p.key} className="rounded-xl border border-border/80 bg-background/40 p-4">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="whitespace-nowrap text-sm font-semibold text-foreground">{m.fees[p.key as keyof typeof m.fees]}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-gold-bright">{p.pct}%</p>
            <p className="mt-1 text-sm text-text-secondary">{d.feeNotes[parts.indexOf(p)]}</p>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-relaxed text-text-secondary">
        {d.feeInteger}
      </p>
    </div>
  );
}

export function SigningFlowDiagram() {
  const { m } = useI18n();
  const d = m.diagrams;
  const steps = d.signing;
  return (
    <div className="overflow-x-auto" dir="ltr">
      <svg viewBox="0 0 960 120" role="img" aria-label={d.signingLabel} className="h-auto w-full min-w-[720px] font-sans">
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
