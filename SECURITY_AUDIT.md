# Security Audit

Date: December 29, 2026
Scope: Soroban contracts in `contracts/` and the web application (Next.js frontend, API routes, Cloudflare Worker).
Method: static analysis (`cargo clippy`, ESLint, TypeScript), contract test suite, manual review against the Stellar/Soroban security guidance and common smart-contract audit checklists (authorization, storage lifetime, arithmetic, oracle integrity, cross-contract calls, escrow invariants, secret hygiene), and live Testnet verification of the web flows.

No third-party audit skills or scripts were installed or executed.

## Tool results

| Check | Result |
| --- | --- |
| `cargo clippy --all-targets -- -D warnings` | Pass after fixes (see below). |
| `cargo fmt --all --check` | Pass. |
| `cargo test --workspace --locked` | Pass: 27 tests across the three contracts. |
| `pnpm run lint` | Pass, 0 errors (4 pre-existing hook warnings in `components/brand/GradientASCII.tsx`). |
| `pnpm run typecheck` | Pass. |
| `pnpm test` (Vitest) | Pass: 145 tests covering formatting, origin checks, rate limiting, Turnstile policy, the sponsorship allowlist, themes, and snapshot caching and validation. |
| `pnpm run build` | Pass. |
| Aikido scan | Not run: the Aikido connector is not signed in on this machine. Pending user sign-in. |

### Clippy fixes

Clippy reported style and clarity lints only: inconsistent digit grouping in date keys, manual range containment checks, a needless borrow, a detached doc comment, and `too_many_arguments` on three ABI entry points whose parameter lists are fixed by the protocol specification (allowed explicitly). No behavioral changes were made. Because two expressions were rewritten, a local rebuild produces different WASM hashes for Reserve Governor and GLG SAC Controller than the deployed WASM; the deployed contracts are unchanged.

## Soroban contract review

| Area | Finding | Status |
| --- | --- | --- |
| Authorization | Privileged entry points call `require_auth` on the relevant admin, operator, custodian, oracle, controller, escrow, or holder. Escrow `request_redemption` and `cancel_expired_redemption` require the holder; `fulfill_redemption` requires the vault operator and checks it matches the stored operator. `record_escrow_settlement` requires the registered escrow contract. | OK |
| Storage TTL | Instance TTL is extended on state changes; persistent redemption records and user indexes are extended on write (threshold ~30 days, extension ~120 days). | OK, with note 3 |
| Arithmetic | Amounts use `checked_mul`, `checked_add`, and `checked_sub` with explicit errors; release profile sets `overflow-checks = true`. Fee accounting conserves totals, including micro-amounts. | OK |
| Oracle integrity | Only registered oracles can submit; prices must be positive. The guard uses the median of fresh quotes and trips on insufficient quorum, staleness, or deviation above the configured bps. Mint capacity and new redemptions are blocked while tripped. | OK, with note 2 |
| Cross-contract calls | Escrow calls the governor (price guard), SAC (transfer/burn), and controller (settlement accounting). State updates follow the external calls or are protected by status checks; a failed sub-call reverts the whole transaction. | OK |
| Escrow invariants | GLG is locked on request, burned on fulfillment, and returned in full on expiry refund. Status checks prevent double fulfillment or refund. | OK, with note 1 |
| Pause controls | Mutating flows check pause flags. | OK |
| Secrets | No secrets in contract code or deployment JSON. | OK |

### Notes and residual risks

1. **Low: fulfillment after expiry.** `fulfill_redemption` does not reject requests whose timelock has expired. If the holder has not yet claimed the refund, the operator can still fulfill. Funds are not lost in either case, but the holder's refund expectation can be preempted. Recommended fix: reject fulfillment when `timestamp >= expires_at`, or allow fulfillment only while pending and unexpired.
2. **Informational: oracle staleness window.** The deployed price guard uses a 7-day staleness window, suitable for a hackathon demo but too long for production pricing. Production should use minutes or hours and automated quote refresh.
3. **Informational: persistent entry archival.** If a pending redemption stays untouched beyond its persistent TTL, the entry can be archived and must be restored before fulfillment or refund. The 120-day extension exceeds the 7-day timelock, so this only matters for abandoned records.
4. **Informational: vault ID validation.** `request_redemption` rejects a zero vault ID but does not check that the vault exists in the governor. This does not affect custody of escrowed GLG.
5. **Informational: unbounded user index.** `UserRedemptions` grows with each request by the same holder. Acceptable at demo scale.

## Web application review

| Area | Control |
| --- | --- |
| Bot protection | Cloudflare Turnstile (managed) on `/api/onboarding` and `/api/sponsor`. Tokens are verified server-side with siteverify, checking success, action, and hostname. Production fails closed if the secret is missing; bypass only applies in development without a secret. One successful onboarding check opens a 15-minute session for that address so the trustline follow-up does not require a second challenge. |
| Rate limiting | Per-IP fixed windows: onboarding 8 / 10 min, build 40 / 10 min, sponsor 20 / 10 min, stored in Cloudflare KV. |
| Faucet protection | Starter grant of 10 GLG once per address, at most 3 grants per IP per day, and at most 30 grants per day globally. |
| Input validation | Zod schemas, strict Stellar public key checks, integer microgram amounts capped at 5 GLG per action, JSON content-type requirement, and 32 KB body limit. |
| Sponsorship allowlist | Only signed envelopes with exactly one operation are sponsored: `transfer_p2p_with_fee` on the controller, `request_redemption` or `cancel_expired_redemption` on the escrow, or a GLG trustline. Fee-bump envelopes, unsigned transactions, non-source-account Soroban authorization, and inner fees above 0.5 XLM are rejected. The sponsor only pays fees and cannot move user funds. |
| Origin checks | State-changing routes reject cross-origin browser requests. Allowed origins: `https://geoledger-full-orbit.mauro-henaog.workers.dev` and `https://orbit-geoledger.atomauro.com` (localhost only in development). `stellar.toml` is intentionally public with CORS `*`, as required by SEP-1. |
| Security headers | Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, Cross-Origin-Opener-Policy. |
| Secret hygiene | Testnet issuer, treasury, and sponsor keys and the Turnstile secret are encrypted Worker secrets. Local `.env*` and `.dev.vars` files are gitignored. Server keys are checked against the expected public keys before signing. |
| Demo wallet | Ephemeral Testnet key stored in session storage. Risk: XSS could read it. Mitigated by CSP and no user-generated HTML; `unsafe-inline` remains for Next.js scripts. Demo funds are Testnet-only. |

### Live verification

- Missing Turnstile token on production onboarding: rejected with 403.
- Invalid Turnstile token: rejected with 403.
- Cross-origin POST: rejected with 403.
- Invalid XDR and invalid public key: rejected with 400.
- End-to-end onboarding, sponsored P2P transfer, and redemption request succeeded on Stellar Testnet through both the Next.js dev server and the Worker runtime.

## 18-Point Application Security Audit

Date: December 29, 2026
Scope: Soroban contracts (`contracts/`), Next.js routes and components (`app/`, `components/`, `lib/`), the standalone Cloudflare Worker (`worker/api.ts`), and the Cloudflare Pages advanced-mode proxy that serves `orbit-geoledger.atomauro.com`.
Method: manual code review, pattern searches for dangerous sinks, live probes against `https://orbit-geoledger.atomauro.com`, and the automated test suites.

| # | Risk | Evidence | Result |
| --- | --- | --- | --- |
| 1 | SQL injection | No SQL database is used. State lives in Soroban contracts, Stellar Horizon/RPC, and Cloudflare KV with fixed key prefixes. `/api/account?address=` accepts only valid Ed25519 public keys. | N/A (no SQL surface) |
| 2 | Cross-site scripting | No `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, or `eval` in application code. React escapes rendered values. Explorer links are built from validated addresses and hashes. CSP: `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`; `'unsafe-inline'` remains for Next.js hydration scripts. | Pass |
| 3 | Cross-site request forgery | `guardOrigin` runs first on every POST route (`/api/onboarding`, `/api/sponsor`, `/api/tx/build`). Cross-origin browser requests get 403 (verified live). Bodies must be `application/json` (415 otherwise), which blocks HTML form posts. No authentication cookies exist. | Pass |
| 4 | Server-side request forgery | Server-side `fetch` targets are fixed: Turnstile siteverify and Friendbot (address passed through `encodeURIComponent` after key validation). Horizon and RPC URLs come from `contracts/deployments/testnet.json`. The Pages proxy builds upstream URLs from the request path on a fixed origin; path normalization kept traversal probes on static 404s (verified live). | Pass |
| 5 | Misconfigured CORS | API responses send no `Access-Control-Allow-Origin` header, and no route allows credentials. `Access-Control-Allow-Origin: *` appears only on public `stellar.toml` (required by SEP-1) and on public static assets served by Pages. | Pass |
| 6 | Remote code execution | No `eval`, `new Function`, or dynamic imports of user input. `child_process` appears only in `scripts/classic.mjs`, a local deployment script that calls `execFileSync` with fixed arguments and is not part of the deployed runtime. | Pass |
| 7 | Prompt injection | The application makes no LLM or AI model calls and builds no prompts. | N/A |
| 8 | Session hijacking | No cookies are issued. The KV onboarding session expires after 15 minutes, is keyed by the validated address, and now stores the client IP that passed Turnstile; reuse from another IP requires a new Turnstile check. The ephemeral Testnet key stays in `sessionStorage` of the same tab. | Pass (hardened) |
| 9 | Exposed API keys | The only `NEXT_PUBLIC_*` value is the public Turnstile site key. Issuer, treasury, sponsor, and Turnstile secrets are encrypted Worker secrets. `.env*` files are gitignored. Secret scan of `git ls-files`, `git log -p --all`, and the live client bundle found no Stellar secret seeds or Turnstile secrets. | Pass |
| 10 | Unprotected endpoints | `/api/onboarding` and `/api/sponsor` require Turnstile (verified live: 403 without a token) plus per-IP KV rate limits. Starter grants are limited to once per address, 3 per IP per day, and 30 per day globally. `/api/tx/build` only builds unsigned XDR, is origin-checked and rate-limited (40 per 10 minutes). GET routes are read-only. Unknown `/api/*` paths return 404; unsupported methods return 405. | Pass |
| 11 | Mass assignment | Every POST body is parsed with a strict Zod schema (`z.strictObject`), so unexpected fields are rejected with 400. Handlers read only named fields. | Pass (hardened) |
| 12 | Unverified webhooks | No webhook endpoints exist. | N/A |
| 13 | Public storage buckets | `GUARD_KV` is bound only to the Worker and is never exposed through a route. Public assets contain logos, images, and static pages only. | Pass |
| 14 | Input validation | Live results: negative, decimal, and oversized amounts return 400; zero and amounts above 5 GLG return 400; invalid keys and contract addresses return 400; self-transfer returns 400; malformed XDR returns 400; non-JSON returns 415; bodies over 32 KB return 413; malformed JSON returns 400. Sponsored envelopes re-check amount bounds, source match, and recipient authorization. | Pass |
| 15 | File upload validation | No upload endpoints exist. A multipart POST to `/api/upload` returns 404. | N/A |
| 16 | Excessive sponsor permissions | The sponsor only wraps a user-signed envelope in a fee-bump. Exactly one operation is allowed: `transfer_p2p_with_fee` on the controller, `request_redemption` or `cancel_expired_redemption` on the escrow, or a GLG trustline. Fee-bump envelopes, unsigned transactions, mismatched operation sources, and non-source-account Soroban auth are rejected. The inner fee plus the fee-bump surcharge is now capped at 0.5 XLM total. | Pass (hardened) |
| 17 | Privilege escalation | Every privileged contract entry point requires authorization: admin (`set_admin` also requires the new admin), relayer, compliance officer, vault operator, custodian, governor, auditor, registered oracle, registered escrow, or the holder. Roles are separated, and `set_admin` uses a two-step confirmation. No HTTP route exposes admin contract calls. | Pass |
| 18 | Authentication bypass | Turnstile bypass applies only when `NODE_ENV === "development"` and the secret is unset; production fails closed without a secret. The deployed Worker bundle compiles the development flag to `false`. No query-parameter or header bypass exists. Turnstile verification now rejects responses with a missing or mismatched action or hostname. | Pass (hardened) |

Summary: 14 Pass, 4 N/A (SQL injection, prompt injection, webhooks, file uploads), 0 open vulnerabilities.

### Hardening applied in this audit

1. Turnstile verification fails closed when the siteverify response omits `action` or `hostname`.
2. The 15-minute onboarding session is bound to the client IP that completed Turnstile, both for onboarding follow-ups and for sponsored trustlines.
3. POST bodies use strict Zod objects, so unknown fields are rejected.
4. The sponsorship fee ceiling now includes the fee-bump surcharge, keeping the sponsor payment at or below 0.5 XLM.

Residual notes: CSP keeps `'unsafe-inline'` for scripts because Next.js static export does not emit nonces. KV rate-limit counters are eventually consistent, which is acceptable for Testnet abuse throttling.

## Re-verification: December 29, 2026 (pre-submission)

Baseline reviewed: `69939c1`, including all changes since `af1a041` (Light/Dark themes, custody Explorer links, resilient snapshot loading, skeletons, and the header connection status popover).
Method: manual review of the new code, pattern searches for dangerous sinks, secret scans of the working tree, `git ls-files`, and `git log -p --all`, live header checks on `https://orbit-geoledger.atomauro.com`, and live probes of `/api/protocol/snapshot?refresh=1`.

### New code reviewed

| Area | Finding | Result |
| --- | --- | --- |
| Theme init script (`app/layout.tsx`, `lib/theme.ts`) | The inline script is a constant string. Its only interpolated value is the compile-time constant storage key `geoledger-theme`; no request, URL, or user data reaches it. The stored value is only compared with `"dark"`, and the result is applied through `classList` and `style.colorScheme`. It uses `dangerouslySetInnerHTML` only for this static script. | Pass |
| `/api/protocol/snapshot?refresh=1` | Before this re-verification, every `refresh=1` request skipped the 15s memory/KV cache and ran a full Testnet load (about 10 Soroban simulations plus Horizon reads) and a KV write. Three consecutive live requests each returned a new `fetchedAt`. The endpoint is public and had no throttle. | Fixed |
| `localStorage` snapshot cache (`lib/client/snapshot-store.ts`) | Malformed JSON was already caught. The structural check was shallow, though: a valid JSON payload with missing nested arrays (`quotes`, `buckets`, `redemptions`) passed and could crash rendering. It now checks every field the UI dereferences, rejects non-object payloads, non-finite or future `savedAt` values, and entries older than 24h. API responses pass through the same check before they are rendered or stored. Stored data is public on-chain state only. `JSON.parse` does not pollute prototypes, and parsed objects are never merged into other objects. | Fixed (robustness) |
| `components/connection-popover.tsx`, `components/protocol-provider.tsx`, `components/skeletons.tsx` | No `dangerouslySetInnerHTML`, `innerHTML`, or `eval`. Explorer links are built from constant contract IDs and open with `target="_blank" rel="noreferrer"`, which implies `noopener` in current browsers. Only public hostnames and public contract IDs are displayed. | Pass |

### Hardening applied

1. **Forced-refresh cooldown.** `?refresh=1` triggers a new Testnet load only when the cached snapshot is older than 8 seconds (`SNAPSHOT_FORCE_REFRESH_COOLDOWN_MS`). Otherwise it returns the cached snapshot. The cooldown is global, keyed on the snapshot timestamp in `GUARD_KV`, so it holds across client IPs. The "Refresh now" button still works and receives a snapshot at most 8 seconds old.
2. **Request coalescing.** Concurrent cache misses and forced refreshes in the same isolate share one upstream load, which prevents stampedes when the cache expires.
3. **Stricter client snapshot validation**, as described above.

### Secret scan

- Working tree (including untracked and ignored files, excluding `node_modules` and build output), tracked files, and full git history (11 commits): no Stellar secret seeds (`S[A-Z2-7]{55}`), private keys, Cloudflare API tokens, or Turnstile secrets.
- `.env.local`, `.env.production.local`, and `worker/.dev.vars` are gitignored and absent from history. The local Testnet signing secrets in those files do not appear in any tracked file or in history. The only tracked env file is `.env.example`, which has empty values.
- The built client bundle contains no Stellar secret seeds.

### Live security headers (before redeploying this change)

`/`, `/terminal`, `/docs`, `/api/protocol/snapshot`, `/api/health`, and `/.well-known/stellar.toml` all returned HTTP 200 with Content-Security-Policy, Strict-Transport-Security (`max-age=63072000; includeSubDomains; preload`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, Permissions-Policy, and Cross-Origin-Opener-Policy. API responses send no `Access-Control-Allow-Origin`. `Access-Control-Allow-Origin: *` appears only on `stellar.toml` (required by SEP-1) and on public static Pages assets.

### 18-point status after re-verification

| # | Risk | Result |
| --- | --- | --- |
| 1 | SQL injection | N/A (no SQL surface) |
| 2 | Cross-site scripting | Pass |
| 3 | Cross-site request forgery | Pass |
| 4 | Server-side request forgery | Pass |
| 5 | Misconfigured CORS | Pass |
| 6 | Remote code execution | Pass |
| 7 | Prompt injection | N/A |
| 8 | Session hijacking | Pass |
| 9 | Exposed API keys | Pass |
| 10 | Unprotected endpoints | Fixed (`?refresh=1` cooldown and coalescing) |
| 11 | Mass assignment | Pass |
| 12 | Unverified webhooks | N/A |
| 13 | Public storage buckets | Pass |
| 14 | Input validation | Pass (client cache validation tightened) |
| 15 | File upload validation | N/A |
| 16 | Excessive sponsor permissions | Pass |
| 17 | Privilege escalation | Pass |
| 18 | Authentication bypass | Pass |

Summary: 14 Pass (1 fixed in this re-verification), 4 N/A, 0 open vulnerabilities.

Residual notes: the forced-refresh cooldown relies on the KV snapshot timestamp, and KV is eventually consistent across locations, so a short burst from several locations can still cause more than one upstream load per cooldown window. This bounds abuse to roughly the same rate as normal cache expiry. CSP still keeps `'unsafe-inline'` for Next.js scripts.

## DeFi Composability & Downstream Risk Model

Scope: what happens when AMMs, lending markets, collateral vaults, or other applications treat GLG as value, and a fault occurs in vault hardware, oracle feeds, or other upstream parts of the protocol. Reviewed against the upgraded contracts deployed on Stellar Testnet (Protocol 30): ReserveGovernor `CBTS4UHJ7Q7GVQE3TDBKJAP4S32XJ3NWSEPGGHNQMVYAPMFRQ5UNEACA`, GlgSacController `CBV7BJPXLFTD2IKEHEUTDTJ2SG24ZVCOQ37LYT4552SCSWQX7EL7UI2J`, RedemptionEscrow `CBYIYDMA4ZSYTAVSHS27PPZ4ESK42IR6UJHU5PDZCS7OTNOY6JUMVDZA`.

### On-chain protections added

| Protection | Contract | Behavior |
| --- | --- | --- |
| `get_protocol_health()` | ReserveGovernor | Read-only, never reverts. Returns `healthy`, `can_mint`, `can_redeem`, `breaker_tripped`, `por_fresh`, `locked_pure_ug`, `external_por_ug`, `median_xau_usd_e6`, and `timestamp`. `can_mint` mirrors `assert_mint_capacity`; `can_redeem` mirrors `assert_redemption_allowed`. Integrators can gate new exposure in one cross-contract call. |
| 24h mint rate-limit | GlgSacController | `max_daily_mint_ug` defaults to 1,000 g per 86,400 s window. `mint()` rolls the window forward when it elapses and rejects any mint that would push `minted_in_window_ug` above the cap (`DailyMintCapExceeded`). Only the admin can change the cap (`set_daily_mint_cap`). `get_mint_rate_limit()` exposes the window. |
| `emergency_pause(bool)` / `is_paused()` | GlgSacController | Admin-only. Blocks `mint()` and managed transfers (`transfer_p2p_with_fee`) and the other controller flows already guarded by the pause flag. It never touches the GLG SAC, so direct `SAC.transfer()` and DeFi liquidations stay live. |
| Non-fee-on-transfer SAC | GLG SAC | Fees are charged only by `transfer_p2p_with_fee`. Direct SAC transfers move the exact amount, which keeps AMM and vault accounting correct. |

### Threat vectors

| # | Vector | Impact if unmitigated | Current on-chain protection | Production practice |
| --- | --- | --- | --- | --- |
| 1 | Compromised RFID reader, vault gateway, or upstream signer tries to mint unbacked GLG and dump it into DeFi pools | Unbacked supply drains pool liquidity | Minting requires the governor relayer, locked reserves in ReserveGovernor, a fresh external PoR within its cap, a healthy oracle median, and the 24h mint cap. Custodian, Vault Operator, Auditor, and Controller keys are separate. | Secure elements never hold mint authority; M-of-N multisig on admin and relayer; timelock on cap increases; monitoring of `get_mint_rate_limit()`. |
| 2 | Issuer compliance flags (`AUTH_REQUIRED`, `AUTH_REVOCABLE`, `AUTH_CLAWBACK_ENABLED`) applied to a DeFi pool contract | Pool accounting breaks and innocent LPs are affected | Pools must be authorized explicitly under `AUTH_REQUIRED` before receiving GLG. Authorization changes require the compliance officer. | Written policy: freeze and clawback only for sanctioned individual accounts under legal order, never arbitrary pool disruption; multisig with timelock for compliance actions; optional wrapped GLG for permissionless venues if required by integrators. |
| 3 | Oracle fault or paused redemptions during DeFi liquidations | Liquidators cannot redeem immediately, creating bad debt if redemption is assumed instant | The circuit breaker halts new minting and new redemption requests but does not freeze secondary GLG transfers. `get_protocol_health()` reports `breaker_tripped`, `can_mint`, and `can_redeem`. RedemptionEscrow refunds escrowed GLG permissionlessly after the 7-day timelock. | Integrators should read `get_protocol_health()` and pause new borrowing when `healthy` is false, keep repayments and liquidations open, and price collateral from market liquidity plus XAU/USD rather than assuming instant physical redemption. |
| 4 | Physical loss, theft, legal dispute, or audit discrepancy reduces vault gold below circulating GLG | Physical de-peg | External PoR cap blocks new minting when locked gold exceeds the audited amount or the audit is stale; solvency is public in the reserve summary and health view. | Bankruptcy-remote custody structure, all-risk insurance on bars, multiple independent custodians, and a multisig-governed pro-rata resolution procedure. |

Liveness summary: faults fail closed for issuance and new redemptions, while existing GLG keeps moving on the SAC. No downstream integration can be trapped by an upstream hardware or oracle failure.

### Verification

- Rust: `cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --workspace --locked` (38 passed), and `stellar contract build --locked` all pass. New tests cover healthy, tripped-breaker, and stale-PoR health views; minting within and above the daily cap; window reset after 86,401 s; emergency pause blocking mint and managed transfer while a direct SAC transfer succeeds; unpause restoring operation; and unauthorized callers failing `require_auth`.
- Live Testnet: `get_protocol_health()` returned `healthy: true`, `can_mint: true`, `can_redeem: true`, `breaker_tripped: false`, `por_fresh: true`; `get_mint_rate_limit()` returned `500.00 / 1,000.00 g` minted in the window; `is_paused()` returned `false`.
- Migration: the legacy GLG supply (480 GLG across holders and the old escrow) was clawed back by the previous controller before it handed SAC admin to the new controller, so supply accounting on the new controller matches the SAC. The same GLG issuer and SAC were kept, so Worker issuer and treasury secrets did not change.

### 18-point status after the composability upgrade

The upgrade adds read-only views, an admin-gated cap setter, and an admin-gated pause. It adds no new public write surface to the web application, no new secrets, and no new external inputs. The snapshot API reads the three new views through the same simulation path and cache, and the client validator now checks the `health` and `mintRateLimit` objects. All 18 points keep their previous status: 14 Pass, 4 N/A, 0 open vulnerabilities.

## Deep Line-by-Line Contract & Live Testnet Audit (Pass 2)

Date: December 29, 2026
Frameworks: Stellar/Soroban Security Guide, OpenZeppelin Smart Contract Audit Checklist, Pashov Audit Group Checklist, and Cyfrin Updraft Security Review Checklist.
Scope: Every line of `contracts/reserve-governor/src/lib.rs` (1,311 LOC), `contracts/glg-sac-controller/src/lib.rs` (1,645 LOC), and `contracts/redemption-escrow/src/lib.rs` (541 LOC), plus all 67 deployed Stellar Testnet transactions and live accounting invariants.

### Findings & Remediation Summary

| ID | Severity | Contract / Location | Finding | Status |
| --- | --- | --- | --- | --- |
| H-1 | High | `GlgSacController` (`finalize_redemption_burn`, `cancel_redemption_escrow`, `record_escrow_settlement`, `redeem_burn`, `clawback_and_burn`) | `i128::checked_sub` on signed integers returns `Some(negative)` rather than `None` when `amount_ug > balance`. A mistaken relayer or compliance officer call could push a user's controller-escrow balance negative and spend or burn another user's escrowed GLG. | **Fixed in source** with explicit `< amount_ug` guards before every `checked_sub` and covered by `test_signed_sub_underflow_blocked_on_escrow_and_settlement`. Live Testnet is unaffected: `GlgSacController` holds `0 GLG` (all live redemptions use `RedemptionEscrow`). |
| M-1 | Medium | `ReserveGovernor` (`remove_oracle`) | `submit_oracle_price` stores `DataKey::OracleQuote(oracle)` in `persistent()` storage, but `remove_oracle` called `env.storage().instance().remove(...)` (wrong tier), leaving stale quotes orphaned in persistent storage if an oracle were re-registered. | **Fixed in source** (`persistent().remove(...)`) and covered by `test_remove_oracle_clears_persistent_quote`. Live Testnet is unaffected (no oracle has been removed/re-registered). |
| L-1 | Low | `GlgSacController` (`set_daily_mint_cap`, `set_ramp_config`, `set_daily_card_limit`) | Input validation ran before `admin.require_auth()` (no state mutated, so not exploitable). | **Hardened in source**: `require_auth()` now executes before input validation. |
| L-2 | Low | `RedemptionEscrow` (`__constructor`) | Constructor accepts any non-zero `timelock_secs` without checking `MIN_TIMELOCK_SECS..=MAX_TIMELOCK_SECS` (enforced in `set_timelock`). | **Fixed in Pass 2 hardening** (see below). |
| L-3 | Low | `RedemptionEscrow` (`request_redemption`) | `UserRedemptions(user)` is a per-user `Vec<u64>` in persistent storage (bounded reads via `MAX_PAGE_SIZE = 50`, unbounded writes per individual user). | Documented; per-user scope cannot DoS other holders or global stats. |
| L-4 | Low | `RedemptionEscrow` (`fulfill_redemption`, `cancel_expired_redemption`) | State status update occurs after the SAC token call and uses `stats.pending_ug -= amount_ug`. Soroban's host VM prohibits contract reentrancy (`ContractError::Reentry`) and release builds enable `overflow-checks = true`. | **Fixed in Pass 2 hardening** (see below). |
| I-1 | Informational | `ReserveGovernor` (`compute_guard`) | `status.observed_deviation_bps = deviation as u32` could truncate on extreme spread values (breaker comparison still uses full `i128`). | **Hardened in source** with saturating clamp `deviation.min(u32::MAX as i128) as u32`. |
| I-2 | Informational | `GlgSacController` (`set_paused`, `emergency_pause`) | Both entry points toggle the same `DataKey::Paused` flag (direct SAC transfers remain live). | Documented as intentional ABI alias. |

### Live Stellar Testnet Verification (67/67 Transactions & Exact Invariants)

- **Transactions:** All **67 unique transaction hashes** referenced across `contracts/deployments/testnet.json`, `README.md`, and the DoraHacks submission draft returned `successful: true` on Horizon Testnet (**0 failed, 0 404**).
- **On-chain WASM verification:** `stellar contract fetch` SHA-256 hashes for `ReserveGovernor` (`4cec950b…`), `GlgSacController` (`be42c061…`), and `RedemptionEscrow` (`016bfd9b…`) matched `contracts/deployments/testnet.json` byte-for-byte prior to the H-1/M-1 source patch. Post-patch local builds produce `e1761440…` (`ReserveGovernor`) and `f6a0aed2…` (`GlgSacController`), with `RedemptionEscrow` unchanged (`016bfd9b…`).
- **Exact GLG supply invariant:**
  - Classic GLG trustline holders (8 authorized accounts: `treasury` `359.70`, `demo_user` `62.97`, `demo_merchant` `6.00`, `fee_pool` `0.33`, 4 onboarded holders `40.00`): **`469.0000000 GLG`**.
  - `RedemptionEscrow` SAC balance (4 open redemptions #2–#5: `5 + 2 + 2 + 2`): **`11.0000000 GLG`**.
  - `GlgSacController` SAC balance: **`0.0000000 GLG`**.
  - **Total on-chain balance:** `469.00 + 11.00 = 480.0000000 GLG` === `GlgSacController.get_supply_state().circulating_ug = 480_000_000` (**0 stroop drift**).
- **Health, Solvency & Compliance Flags:**
  - `ReserveGovernor.get_protocol_health()`: `healthy: true`, `can_mint: true`, `can_redeem: true`, `breaker_tripped: false`, `por_fresh: true`, `locked_pure_ug: 999_999_990`, `external_por_ug: 1_000_000_000`, `solvency: 208.33%`.
  - `GLG` Issuer (`GA4JGX…KCCK`): `auth_required: true`, `auth_revocable: true`, `auth_clawback_enabled: true`, `home_domain: "orbit-geoledger.atomauro.com"`.
  - `GLG SAC.admin()`: `CBV7BJPXLFTD2IKEHEUTDTJ2SG24ZVCOQ37LYT4552SCSWQX7EL7UI2J` (`GlgSacController`).
- **Post-patch verification:** `cargo fmt --all --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --workspace --locked` (**40/40 passed**), and `stellar contract build --locked` all pass cleanly.

### Official Checklist Cross-Check (Stellar, OpenZeppelin & Pashov `x-ray`)

Read-only cross-check against official upstream Markdown checklists (no external scripts installed or executed):
- **`stellar/stellar-dev-skill` (`skills/stellar-smart-contracts/security.md`, 12 vulnerability classes):**
  - *#1 Missing auth & #2 Auth replay through middleware:* **Pass.** Every privileged and user-funded entry point calls `require_auth()` at the outer contract boundary against storage-loaded authority addresses (never trusting caller-supplied privileged roles).
  - *#3 Reinitialization:* **Pass.** All 3 contracts use CAP-0058 `__constructor` (cannot be re-invoked).
  - *#4 Arbitrary contract calls:* **Pass.** External contract addresses (`Sac`, `GlgController`, `ReserveGovernor`, `RedemptionEscrowContract`) are stored in instance storage and admin-configured only.
  - *#8 Storage & TTL safety:* **Pass (after M-1 fix).** Instance & persistent TTLs extended on writes; `remove_oracle` now clears `persistent()` storage; no TTL is relied upon as an access-control expiration (timelocks and oracle staleness use explicit `env.ledger().timestamp()` checks).
  - *#9 Cross-contract return validation:* **Pass.** Oracle quotes enforce `price_e7 > 0`, `observed_at <= now`, monotonic `observed_at`, quorum, staleness, and median spread bounds.
  - *#10 Resource exhaustion / griefing:* **Pass.** Loops are bounded (`MAX_BATCH_PARCELS = 50`, `MAX_ORACLES = 9`, `MAX_BATCH_ACCOUNTS = 32`, `MAX_PAGE_SIZE = 50`).
  - *#12 Malformed / short byte inputs:* **Pass.** All hashes use fixed-size `BytesN<32>` validated at the call boundary plus explicit zero-hash checks (no raw `Bytes::slice` or `from_xdr`).
- **`OpenZeppelin/openzeppelin-skills` (`develop-secure-contracts`, `setup-stellar-contracts`, `upgrade-stellar-contracts`):**
  - *Role separation & 2-party admin handover:* **Pass.** Distinct `Admin`, `GovernorRelayer`, `ComplianceOfficer`, `VaultOperator`, `Custodian`, `Governor`, `Auditor`, `Oracle` roles; `GlgSacController::set_admin` requires both `admin.require_auth()` and `new_admin.require_auth()`; `handover_sac_admin` enables clean SAC migration to multisig.
  - *Upgrade / storage layout hygiene:* **Pass.** Contracts are immutable WASM (no unguarded `update_current_contract_wasm`); upgrades migrate cleanly via `handover_sac_admin` and new contract deployment.
- **Pashov Audit Group `x-ray` Guard-Lifting & Invariant Matrix (`pashov/skills`):**
  - *Guard lifting (56 mutating/privileged entry points across all 3 contracts):* **100% guarded** — 19 in `ReserveGovernor`, 30 in `GlgSacController`, 7 in `RedemptionEscrow`. Zero unguarded state mutations.
  - *Protocol invariants verified on-chain & in tests:*
    1. `sum(GLG balances) == CirculatingStellarUg`: **469.00 + 11.00 == 480.00 GLG** (0 stroop drift).
    2. `SAC.balance(RedemptionEscrow) == Stats.pending_ug`: **11.00 == 11.00 GLG** across open redemptions #2–#5.
    3. `mint_amount <= min(locked_pure_ug - circulating, external_por_ug - circulating, max_daily_mint_ug - minted_in_window_ug)`: enforced across `ReserveGovernor::assert_mint_capacity` + `GlgSacController::consume_mint_allowance`.
    4. `sum(fee_buckets) == total_collected_ug`: exact conservation via 10-slot Bresenham schedule (tested 1..100,000 ug).
    5. *Asymmetry / Trust-gap check:* `cancel_expired_redemption` intentionally omits `require_not_paused` so holders can always reclaim funds after the 7-day timelock even if an admin pauses the escrow; `clawback_and_burn` remains active while paused for regulatory orders; direct SAC secondary transfers remain live during `emergency_pause` so DeFi pools are never frozen. Single-signer Testnet `Admin` / `Relayer` keys are explicitly documented as requiring M-of-N multisig + timelock in production.

## Pass 2 Complete Security Hardening & Independent Re-Audit

Date: December 29, 2026
Scope: all three Soroban contracts, the Cloudflare Worker and API routes, the Next.js frontend, and the GitHub Actions workflow, followed by a clean Testnet redeploy.

### Contract fixes

| ID | Severity | Location | Fix | Regression test |
| --- | --- | --- | --- | --- |
| L-2 | Low | `RedemptionEscrow` (`__constructor`) | A non-zero `timelock_secs` outside `MIN_TIMELOCK_SECS..=MAX_TIMELOCK_SECS` now aborts deployment with `Error::InvalidTimelock`. Zero still selects the 7-day default. | `constructor_enforces_timelock_bounds` |
| L-4 | Low | `RedemptionEscrow` (`fulfill_redemption`, `cancel_expired_redemption`) | Checks-effects-interactions: the redemption status, receipt, and stats are written and TTLs extended before the SAC `burn`/`transfer` and the controller settlement call. `pending_ug` is reduced through `decrease_pending`, which rejects `pending_ug < amount_ug` before `checked_sub` (signed `i128` subtraction would otherwise accept a negative result) with new error `Error::Underflow = 12`. | `settlement_rejects_inconsistent_pending_accounting_before_token_calls` |

### Independent re-audit results

- **Contracts:** re-read every entry point of `ReserveGovernor`, `GlgSacController`, and `RedemptionEscrow` for signed/unsigned arithmetic, division rounding, timestamp handling, TTL/storage growth, event spoofing, authorization, and cross-contract trust. Signed subtractions in `GlgSacController` already carry explicit lower-bound guards (H-1 fix). `unlock_for_redemption` rejects a negative result because the caller-supplied resulting backing is validated as non-negative and compared against the post-unlock total. Oracle freshness uses `saturating_sub` against `observed_at`, and future `observed_at` values are rejected. Fee rounding uses ceiling division and the 10-slot fee split conserves the total. Card daily limits are keyed by a ledger-derived day bucket that must match the caller input. No new contract vulnerability was found. L-3 (per-user redemption index growth) remains documented: it is scoped to one user, each append is paid for by that user, and a failed write reverts the whole transaction.
- **Cloudflare Worker and API:** CSP, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, and Permissions-Policy are set on every response by `worker/api.ts` and `next.config.ts`. Turnstile verification checks success, action, and hostname and fails closed when the secret is missing outside development. POST routes enforce same-origin checks, strict Zod schemas, and a 32 KB body limit. The only outbound URLs are fixed Stellar endpoints; Friendbot receives an `encodeURIComponent` validated public key, so there is no SSRF sink. Rate-limit keys prefer `cf-connecting-ip`. The KV snapshot cache is writable only by the Worker and is parsed defensively.
- **Frontend:** no `dangerouslySetInnerHTML` other than the static theme/intro bootstrap script built from constants. Dynamic links point to fixed Explorer, repository, or in-page anchors. The localStorage snapshot cache validates structure, age, and clock skew. **Hardened:** `restoreDemoWallet` now validates the stored demo wallet record and rejects malformed entries or invalid secret seeds instead of throwing during restore.
- **CI (Aikido):** the Aikido local scan (`aikido_scan_paths`, 112 source and config files) initially reported 5 GitHub Actions findings in `.github/workflows/ci.yml`: 3 unpinned third-party actions (Aikido severity score 70) (`dtolnay/rust-toolchain@stable`, `Swatinem/rust-cache@v2`, `pnpm/action-setup@v4`) and 2 `actions/checkout` steps (severity score 30) relying on the default `persist-credentials`. All actions are now pinned to full commit SHAs (including `actions/checkout` and `actions/setup-node`), and both checkout steps set `persist-credentials: false`. The re-scan of the same 112 files returned **0 issues**.
- **Secret scan:** no secret seeds, private keys, or tokens in tracked files or git history. Testnet signing keys remain outside the repository.

### Verification

- `cargo fmt --all --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --workspace --locked` (**42/42 passed**: 16 ReserveGovernor, 16 GlgSacController, 10 RedemptionEscrow), `stellar contract build --locked`, `pnpm lint` (0 errors), `pnpm typecheck`, `pnpm test` (**156/156 passed**), and `pnpm build` pass.

### Clean Testnet redeploy

| Contract | New ID | WASM SHA-256 (local build = on-chain fetch) |
| --- | --- | --- |
| ReserveGovernor | `CAYL2K7RR3LBQKHAWBFSBD3XXJZFI3DYRXVPNMN4CFQAJRT6SVN5GYJM` | `e1761440a213a3272b87ebe61bc7ce5299f20129d3a2ac8544dbb55d3e6d16b2` |
| GlgSacController | `CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4` | `f6a0aed2a7fb0b63c489cdf82825199d60171245a737176cc288ca4c73967df5` |
| RedemptionEscrow | `CCY7TFZEDORZVEQA3LNQXBZBDICHQLCSCGENX5LUINZTOUI4NP2UELPJ` | `095f2dd3824b543b6805a8cbd42038e63505fd84160ac7762fc1d347a2ebff05` |

- `stellar contract fetch` confirmed all three on-chain WASM binaries match the local `stellar contract build --locked` artifacts byte for byte.
- The GLG issuer `GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK` and SAC `CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M` are unchanged. The previous controller `CBV7BJPXLFTD2IKEHEUTDTJ2SG24ZVCOQ37LYT4552SCSWQX7EL7UI2J` clawed back the GLG supply and handed SAC admin to `CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4`; `SAC.admin()` now returns `CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4`.
- Re-initialized roles, the pilot parcel (scan, assignment, lock), three oracles and price guard, external PoR with enforcement, the Colombia traceability root, the 24h mint cap (1,000 g), and the 7-day escrow timelock; replayed mint, managed transfers, one fulfilled and four open redemptions, and restored the four 10 GLG starter grants.
- `get_protocol_health()`: `healthy: true`. `get_mint_rate_limit()`: cap 1,000 g, 500 g minted in the window.
- Accounting: 469.0000000 GLG across 8 authorized holder accounts + 11.0000000 GLG in `RedemptionEscrow` + 0 GLG in the controller = 480.0000000 GLG = `circulating_ug` (**0 stroop drift**).
