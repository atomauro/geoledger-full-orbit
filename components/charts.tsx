"use client";

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { GOLD, chartAxis, chartTooltipStyle } from "./ui";
import { useI18n } from "./locale-provider";
import { fmt, translateFeeBucket } from "@/lib/i18n";

const grams = (ug: string | number) => Number(ug) / 1_000_000;
const usd = (e7: string | number) => Number(e7) / 1e7;
const fmtG = (v: number) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} g`;

/** Locked reserves vs circulating supply, gold-app "Reservas vs gramos" styling. */
export function SolvencyChart({
  lockedUg,
  circulatingUg,
  auditedUg,
  pendingEscrowUg,
}: {
  lockedUg: string;
  circulatingUg: string;
  auditedUg: string;
  pendingEscrowUg: string;
}) {
  const { m } = useI18n();
  const data = [
    { name: m.charts.locked, value: grams(lockedUg), fill: GOLD },
    { name: m.charts.audited, value: grams(auditedUg), fill: "var(--chart-audit)" },
    { name: m.charts.circulating, value: grams(circulatingUg), fill: "var(--chart-blue)" },
    { name: m.charts.escrow, value: grams(pendingEscrowUg), fill: "var(--chart-violet)" },
  ];
  return (
    <div className="h-[250px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 8, left: -8, bottom: 0 }} barSize={44}>
          <defs>
            <linearGradient id="solvGold" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-gold-start)" stopOpacity={0.95} />
              <stop offset="100%" stopColor={GOLD} stopOpacity={0.55} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="name" {...chartAxis} interval={0} tick={{ ...chartAxis.tick, fontSize: 12 }} />
          <YAxis {...chartAxis} tickFormatter={(v: number) => v.toLocaleString("en-US")} />
          <Tooltip {...chartTooltipStyle} formatter={(v) => [fmtG(Number(v)), m.charts.amount]} />
          <Bar dataKey="value" radius={[8, 8, 0, 0]}>
            {data.map((d) => (
              <Cell key={d.name} fill={d.name === m.charts.locked ? "url(#solvGold)" : d.fill} fillOpacity={d.name === m.charts.locked ? 1 : 0.8} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Oracle quotes against the guarded median and the allowed deviation band. */
export function OracleChart({
  quotes,
  medianE7,
  maxDeviationBps,
}: {
  quotes: { oracle: string; priceE7: string }[];
  medianE7: string;
  maxDeviationBps: number;
}) {
  const { m } = useI18n();
  const median = usd(medianE7);
  const band = (median * maxDeviationBps) / 10_000;
  const data = quotes.map((q, i) => {
    const price = usd(q.priceE7);
    return { name: fmt(m.charts.oracle, { n: i + 1 }), price, median, deviationBps: median ? ((price - median) / median) * 10_000 : 0 };
  });
  const prices = data.map((d) => d.price);
  const lo = Math.min(...prices, median - band);
  const hi = Math.max(...prices, median + band);
  const pad = Math.max((hi - lo) * 0.6, median * 0.001);
  return (
    <div className="h-[230px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 12, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="oracleFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={GOLD} stopOpacity={0.35} />
              <stop offset="95%" stopColor={GOLD} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="name" {...chartAxis} />
          <YAxis
            {...chartAxis}
            domain={[Math.floor(lo - pad), Math.ceil(hi + pad)]}
            tickFormatter={(v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
            width={58}
          />
          <Tooltip
            {...chartTooltipStyle}
            formatter={(v, name) =>
              name === "median"
                ? [`$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`, m.charts.guardedMedian]
                : [`$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`, m.charts.quote]
            }
          />
          <ReferenceLine y={median + band} stroke="var(--chart-danger)" strokeDasharray="4 4" strokeOpacity={0.6} label={{ value: `+${maxDeviationBps} bps`, fill: "var(--chart-danger)", fontSize: 12, position: "insideTopRight" }} />
          <ReferenceLine y={median - band} stroke="var(--chart-danger)" strokeDasharray="4 4" strokeOpacity={0.6} label={{ value: `−${maxDeviationBps} bps`, fill: "var(--chart-danger)", fontSize: 12, position: "insideBottomRight" }} />
          <Area type="monotone" dataKey="price" stroke={GOLD} strokeWidth={2} fill="url(#oracleFill)" />
          <Line type="monotone" dataKey="median" stroke="var(--chart-blue)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
          <Line type="monotone" dataKey="price" stroke="transparent" dot={{ r: 5, fill: GOLD, stroke: "var(--chart-point)", strokeWidth: 2 }} activeDot={{ r: 6 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export const FEE_COLORS: Record<string, string> = {
  holders: "var(--fee-holders)",
  velocity: "var(--fee-velocity)",
  producers: "var(--fee-producers)",
  merchants: "var(--fee-merchants)",
  operations: "var(--fee-operations)",
};

/** Donut of the 5-way fee split. */
export function FeeDonut({ buckets, totalLabel }: { buckets: { key: string; label: string; shareBps: number }[]; totalLabel: string }) {
  const { m, locale } = useI18n();
  const data = buckets.map((b) => ({ name: translateFeeBucket(locale, b.key, b.label), value: b.shareBps / 100, key: b.key }));
  return (
    <div className="relative h-[220px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="92%" paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>
            {data.map((d) => (
              <Cell key={d.key} fill={FEE_COLORS[d.key] ?? GOLD} />
            ))}
          </Pie>
          <Tooltip {...chartTooltipStyle} formatter={(v, name) => [`${Number(v)}%`, String(name)]} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold tabular-nums text-foreground">{totalLabel}</span>
        <span className="text-xs uppercase tracking-wider text-muted-foreground">{m.charts.gramsInPool}</span>
      </div>
    </div>
  );
}
