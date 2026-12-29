import type { Metadata } from "next";
import { DocsContent } from "@/components/docs-content";

export const metadata: Metadata = {
  title: "Protocol Docs",
  description: "GeoLedger Full Orbit architecture for active on-chain RWA settlement, compliance, redemption escrow, and DeFi risk enforcement on Stellar Testnet.",
};

export default function DocsPage() {
  return <DocsContent />;
}
