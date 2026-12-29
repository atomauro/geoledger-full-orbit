"use client";

import { useI18n } from "@/components/locale-provider";

export function SkeletonBar({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`geo-skeleton block rounded-md ${className}`} />;
}

/** Matches the exact height and layout of the 4 KPI Stat cards to avoid layout shift. */
export function ReserveStatsSkeleton() {
  const { m } = useI18n();
  return (
    <div
      className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4"
      role="status"
      aria-busy="true"
      aria-label={m.skeleton.metrics}
    >
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="min-w-0 rounded-xl border border-border bg-card p-3.5 md:p-5">
          <div className="flex items-start justify-between gap-2 md:gap-3">
            <SkeletonBar className="mt-1 h-3.5 w-24 md:w-28" />
            <span aria-hidden className="geo-skeleton h-7 w-7 shrink-0 rounded-full md:h-9 md:w-9" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <SkeletonBar className="h-7 w-28 md:h-8 md:w-32" />
            <SkeletonBar className="h-4 w-10" />
          </div>
          <SkeletonBar className="mt-2.5 h-3.5 w-36 max-w-full" />
        </div>
      ))}
    </div>
  );
}

/** Full-dashboard skeleton covering KPIs, Solvency/Vault, Price Guard/Fee Split, and Escrow. */
export function DashboardSkeleton() {
  const { m } = useI18n();
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label={m.skeleton.protocol}>
      <ReserveStatsSkeleton />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-4 md:p-5 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span aria-hidden className="geo-skeleton h-8 w-8 shrink-0 rounded-lg" />
              <div className="space-y-2">
                <SkeletonBar className="h-5 w-52" />
                <SkeletonBar className="h-3.5 w-72 max-w-[60vw]" />
              </div>
            </div>
            <SkeletonBar className="h-6 w-28 rounded-full" />
          </div>
          <div className="mt-6 flex h-52 items-end gap-4 px-2">
            <SkeletonBar className="h-[88%] flex-1 rounded-t-lg" />
            <SkeletonBar className="h-[92%] flex-1 rounded-t-lg" />
            <SkeletonBar className="h-[44%] flex-1 rounded-t-lg" />
            <SkeletonBar className="h-[16%] flex-1 rounded-t-lg" />
          </div>
          <div className="mt-4 flex flex-wrap gap-4">
            <SkeletonBar className="h-3.5 w-24" />
            <SkeletonBar className="h-3.5 w-28" />
            <SkeletonBar className="h-3.5 w-24" />
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-4 md:p-5">
          <div className="flex items-start gap-3">
            <span aria-hidden className="geo-skeleton h-8 w-8 shrink-0 rounded-lg" />
            <div className="space-y-2">
              <SkeletonBar className="h-3 w-24" />
              <SkeletonBar className="h-5 w-44" />
            </div>
          </div>
          <SkeletonBar className="mt-4 h-16 w-full rounded-xl" />
          <div className="mt-4 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3 border-b border-border/50 pb-2.5 last:border-0">
                <SkeletonBar className="h-3.5 w-24" />
                <SkeletonBar className="h-3.5 w-28" />
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <section className="rounded-xl border border-border bg-card p-4 md:p-5 lg:col-span-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <SkeletonBar className="h-3 w-32" />
              <SkeletonBar className="h-5 w-48" />
            </div>
            <SkeletonBar className="h-6 w-36 rounded-full" />
          </div>
          <SkeletonBar className="mt-5 h-44 w-full rounded-xl" />
        </section>

        <section className="rounded-xl border border-border bg-card p-4 md:p-5 lg:col-span-2">
          <div className="space-y-2">
            <SkeletonBar className="h-3 w-28" />
            <SkeletonBar className="h-5 w-40" />
          </div>
          <div className="mt-5 flex items-center justify-center">
            <span aria-hidden className="geo-skeleton h-40 w-40 rounded-full" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <SkeletonBar className="h-7 w-full rounded-lg" />
            <SkeletonBar className="h-7 w-full rounded-lg" />
          </div>
        </section>
      </div>
    </div>
  );
}

/** Skeleton for the /docs live telemetry panel. */
export function DocsTelemetrySkeleton() {
  const { m } = useI18n();
  return (
    <div className="mt-5 space-y-5" role="status" aria-busy="true" aria-label={m.skeleton.telemetry}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-border/80 bg-background/40 p-4">
            <SkeletonBar className="h-3 w-24" />
            <SkeletonBar className="mt-3 h-7 w-28" />
            <SkeletonBar className="mt-2 h-3.5 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl border border-border/80 bg-background/40 p-3">
            <div className="mb-3 flex items-center justify-between">
              <SkeletonBar className="h-4 w-36" />
              <SkeletonBar className="h-5 w-12 rounded-full" />
            </div>
            <SkeletonBar className="h-40 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Skeleton for the /terminal Fee Pool & Escrow panel. */
export function TerminalProtocolSkeleton() {
  const { m } = useI18n();
  return (
    <div className="space-y-4" role="status" aria-busy="true" aria-label={m.skeleton.state}>
      <div>
        <SkeletonBar className="h-10 w-40" />
        <SkeletonBar className="mt-2 h-3.5 w-28" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="rounded-lg border hairline p-2.5">
            <SkeletonBar className="mx-auto h-3.5 w-14" />
            <SkeletonBar className="mx-auto mt-2 h-5 w-10" />
            <SkeletonBar className="mx-auto mt-1.5 h-3 w-12" />
          </div>
        ))}
      </div>
      <div className="border-t border-border pt-5">
        <div className="flex items-center justify-between">
          <SkeletonBar className="h-5 w-36" />
          <SkeletonBar className="h-4 w-16" />
        </div>
        <div className="mt-3 space-y-2">
          <SkeletonBar className="h-14 w-full rounded-xl" />
          <SkeletonBar className="h-14 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
