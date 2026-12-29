import { CONTRACTS, NETWORK_LABEL } from "@/lib/deployment";
import { server } from "@/lib/server/simulate";
import { json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET() {
  let ledger: number | null = null;
  let rpcStatus = "unavailable";
  try {
    const [health, latest] = await Promise.all([server.getHealth(), server.getLatestLedger()]);
    rpcStatus = health.status;
    ledger = latest.sequence;
  } catch {
    rpcStatus = "unavailable";
  }
  return json({
    ok: rpcStatus === "healthy",
    service: "geoledger-full-orbit",
    network: NETWORK_LABEL,
    rpc: rpcStatus,
    ledger,
    contracts: CONTRACTS,
    time: new Date().toISOString(),
  }, rpcStatus === "healthy" ? 200 : 503);
}
