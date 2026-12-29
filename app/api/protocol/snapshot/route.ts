import { fail, json } from "@/lib/server/http";
import { isTimeoutError, TIMEOUT_MESSAGE } from "@/lib/errors";
import { loadCachedSnapshot } from "@/lib/server/snapshot";

export const dynamic = "force-dynamic";

export async function GET(request?: Request) {
  try {
    const forceRefresh = request ? new URL(request.url).searchParams.get("refresh") === "1" : false;
    const snapshot = await loadCachedSnapshot({ forceRefresh });
    const status = snapshot.meta?.status ?? "live";
    return json(snapshot, 200, {
      "Cache-Control": forceRefresh || status === "cached" ? "no-store" : "public, max-age=5, s-maxage=5",
      "X-Snapshot-Status": status,
    });
  } catch (err) {
    console.error(JSON.stringify({ level: "error", route: "snapshot", message: err instanceof Error ? err.message : "unknown" }));
    if (isTimeoutError(err)) return fail(TIMEOUT_MESSAGE, 504, { code: "TIMEOUT" });
    return fail("Unable to read protocol state from Stellar Testnet. Refresh the page and try again.", 502);
  }
}
