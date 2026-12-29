"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Legacy route preserved for existing links. */
export default function LegacyTerminalPage() {
  useEffect(() => {
    window.location.replace("/terminal" + window.location.search + window.location.hash);
  }, []);

  return (
    <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
      <p className="text-base text-foreground">Opening the Gold Terminal…</p>
      <Link href="/terminal" replace className="text-sm text-gold underline underline-offset-4">Continue to Gold Terminal</Link>
    </div>
  );
}
