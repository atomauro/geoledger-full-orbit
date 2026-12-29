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
| `npm run lint` | Pass, 0 errors. |
| `npm run typecheck` | Pass. |
| `npm test` (Vitest) | Pass: 20 tests covering formatting, origin checks, rate limiting, Turnstile policy, and the sponsorship allowlist. |
| `npm run build` | Pass. |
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
