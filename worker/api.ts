// Standalone Cloudflare Worker that serves the API and stellar.toml when the frontend is deployed as static assets.
import { GET as account } from "../app/api/account/route";
import { GET as health } from "../app/api/health/route";
import { POST as onboarding } from "../app/api/onboarding/route";
import { GET as snapshot } from "../app/api/protocol/snapshot/route";
import { POST as sponsor } from "../app/api/sponsor/route";
import { POST as build } from "../app/api/tx/build/route";
import { GET as stellarToml } from "../app/.well-known/stellar.toml/route";

interface Env extends CloudflareEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://challenges.cloudflare.com https://albedo.link",
    "frame-src https://challenges.cloudflare.com https://albedo.link",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; "),
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self)",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "X-DNS-Prefetch-Control": "off",
};

const ASSET_CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  json: "application/json",
  webmanifest: "application/manifest+json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  ico: "image/x-icon",
  woff2: "font/woff2",
  woff: "font/woff",
  map: "application/json",
};

/** Restore missing or generic Content-Type values from the asset extension. */
function withAssetContentType(response: Response, pathname: string): Response {
  const contentType = response.headers.get("content-type");
  if (contentType && contentType !== "application/octet-stream") return response;
  const last = pathname.split("/").pop() ?? "";
  const ext = last.includes(".") ? last.split(".").pop()!.toLowerCase() : "html";
  const type = ASSET_CONTENT_TYPES[ext] ?? (response.status === 404 ? "text/html; charset=utf-8" : undefined);
  if (!type) return response;
  const out = new Response(response.body, response);
  out.headers.set("content-type", type);
  return out;
}

type Handler = (request: Request) => Promise<Response> | Response;

const routes: Record<string, Partial<Record<"GET" | "POST", Handler>>> = {
  "/api/health": { GET: health },
  "/api/protocol/snapshot": { GET: snapshot },
  "/api/account": { GET: account },
  "/api/onboarding": { POST: onboarding },
  "/api/sponsor": { POST: sponsor },
  "/api/tx/build": { POST: build },
  "/.well-known/stellar.toml": { GET: stellarToml },
};

function withHeaders(response: Response, extra: Record<string, string> = {}): Response {
  const out = new Response(response.body, response);
  for (const [key, value] of Object.entries({ ...SECURITY_HEADERS, ...extra })) out.headers.set(key, value);
  return out;
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Route handlers read secrets from process.env, which nodejs_compat populates from Worker bindings.
    globalThis.__GEOLEDGER_ENV__ = env;
    const url = new URL(request.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, "") : url.pathname;
    if (path === "/demo" || path === "/demo.html") {
      return withHeaders(new Response(null, { status: 308, headers: { Location: "/terminal" + url.search } }));
    }
    const route = routes[path];
    if (route) {
      if (request.method === "OPTIONS") return withHeaders(new Response(null, { status: 204 }));
      const handler = route[request.method as "GET" | "POST"];
      if (!handler) return withHeaders(Response.json({ ok: false, error: "Method not allowed." }, { status: 405 }));
      const response = await handler(request);
      return withHeaders(response, path === "/.well-known/stellar.toml" ? { "Access-Control-Allow-Origin": "*" } : {});
    }
    if (path.startsWith("/api/")) return withHeaders(Response.json({ ok: false, error: "Not found." }, { status: 404 }));
    return withHeaders(withAssetContentType(await env.ASSETS.fetch(request), url.pathname));
  },
};

export default worker;
