"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { explorer } from "@/lib/deployment";
import { shortId } from "@/lib/format";
import { StellarLogo } from "./brand/StellarLogo";
import { copyToast } from "./transaction-toast";
import { sileo } from "sileo";

export function WalletAddress({ address }: { address: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setState("copied");
      copyToast("Wallet address copied");
    } catch {
      setState("error");
      sileo.error({ title: "Unable to copy address", description: "Select and copy the wallet address manually." });
    }
  };

  return (
    <div className="mt-3">
      <div className="flex min-w-0 items-center gap-1 rounded-xl border border-border bg-background/60 p-1 pl-3">
        <code title={address} className="min-w-0 flex-1 truncate font-mono text-sm text-foreground">{shortId(address, 6, 6)}</code>
        <button type="button" onClick={() => void copy()} aria-label={state === "copied" ? "Address copied" : "Copy wallet address"} title="Copy wallet address" className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-gold">
          {state === "copied" ? <Check aria-hidden className="h-4 w-4 text-success-soft" /> : <Copy aria-hidden className="h-4 w-4" />}
        </button>
        <span aria-hidden className="h-6 w-px shrink-0 bg-border" />
        <a href={explorer.account(address)} target="_blank" rel="noreferrer" aria-label="View wallet on Explorer" title="View on Explorer" className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm text-foreground transition-colors hover:bg-surface-hover hover:text-gold focus-visible:ring-2 focus-visible:ring-gold">
          <StellarLogo className="h-4 w-4" />
          <ExternalLink aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
        </a>
      </div>
      <p role="status" className={state === "idle" ? "sr-only" : "mt-2 text-sm text-muted-foreground"}>
        {state === "copied" ? "Wallet address copied." : state === "error" ? "Unable to copy the address. Select and copy it manually." : ""}
      </p>
    </div>
  );
}
