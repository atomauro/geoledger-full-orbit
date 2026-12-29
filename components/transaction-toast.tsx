import { ExternalLink } from "lucide-react";
import { sileo } from "sileo";
import { explorer } from "@/lib/deployment";
import { StellarLogo } from "./brand/StellarLogo";

export function transactionToast(title: string, description: string, hash: string) {
  sileo.success({
    title,
    duration: 8000,
    description: (
      <div className="space-y-1">
        <p>{description}</p>
        <a href={explorer.tx(hash)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 font-medium text-gold-bright underline-offset-4 hover:underline">
          <StellarLogo className="h-4 w-4" />
          View on Stellar Expert
          <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        </a>
      </div>
    ),
  });
}

export function copyToast(title: string, description?: string) {
  sileo.success({ title, description, duration: 3000 });
}
