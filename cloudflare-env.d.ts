// Bindings and secrets available to the Worker. Secrets are set with `wrangler secret put`.
interface CloudflareEnv {
  GUARD_KV?: KVNamespace;
  STELLAR_ISSUER_SECRET?: string;
  STELLAR_TREASURY_SECRET?: string;
  STELLAR_SPONSOR_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_HOSTNAMES?: string;
  ALLOWED_ORIGINS?: string;
  NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string;
}
