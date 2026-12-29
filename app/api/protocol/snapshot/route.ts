import { fail, json } from "@/lib/server/http";
import { isTimeoutError, TIMEOUT_MESSAGE } from "@/lib/errors";
import { loadSnapshot } from "@/lib/server/snapshot";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await loadSnapshot();
    return json(snapshot, 200, { "Cache-Control": "public, max-age=5, s-maxage=5" });
  } catch (err) {
    console.error(JSON.stringify({ level: "error", route: "snapshot", message: err instanceof Error ? err.message : "unknown" }));
    if (isTimeoutError(err)) return fail(TIMEOUT_MESSAGE, 504, { code: "TIMEOUT" });
    return fail("Unable to read protocol state from Stellar Testnet. Refresh the page and try again.", 502);
  }
}
