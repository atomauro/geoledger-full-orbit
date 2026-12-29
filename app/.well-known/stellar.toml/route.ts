import { STELLAR_TOML } from "@/lib/stellar-toml";

export const dynamic = "force-static";



export function GET() {
  return new Response(STELLAR_TOML, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
