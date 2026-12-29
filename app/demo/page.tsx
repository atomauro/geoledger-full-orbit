"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useI18n } from "@/components/locale-provider";

/** Legacy route preserved for existing links. */
export default function LegacyTerminalPage() {
  const { m } = useI18n();
  useEffect(() => {
    window.location.replace("/terminal" + window.location.search + window.location.hash);
  }, []);

  return (
    <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
      <p className="text-base text-foreground">{m.legacy.opening}</p>
      <Link href="/terminal" replace className="text-sm text-gold underline underline-offset-4">{m.legacy.continue}</Link>
    </div>
  );
}
