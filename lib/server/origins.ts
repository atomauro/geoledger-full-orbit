export const DEFAULT_ORIGINS = [
  "https://geoledger-full-orbit.mauro-henaog.workers.dev",
  "https://orbit-geoledger.atomauro.com",
  "https://geoledger-full-orbit.pages.dev",
];

const LOCAL_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:8787", "http://127.0.0.1:8787"];

export function allowedOrigins(configured?: string, development = false): Set<string> {
  const list = configured
    ? configured.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_ORIGINS;
  return new Set(development ? [...list, ...LOCAL_ORIGINS] : list);
}

/**
 * Rejects cross-site browser requests. Requests without an Origin header
 * (same-origin navigations, curl) are allowed only when not marked cross-site.
 */
export function checkOrigin(headers: Headers, allowed: Set<string>): { ok: boolean; origin: string | null } {
  const origin = headers.get("origin");
  if (origin) return { ok: allowed.has(origin), origin };
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return { ok: false, origin: null };
  return { ok: true, origin: null };
}
