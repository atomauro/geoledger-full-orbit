# GeoLedger Full Orbit

Institutional real-world asset protocol for physical gold on Stellar. **1 GLG = 1 gram of fine gold.** Circulating GLG supply is capped by physically locked, RFID-traced gold, checked against an external Proof-of-Reserves attestation and a multi-oracle XAU/USD price guard.

**Live app:** https://orbit-geoledger.atomauro.com
**Worker origin:** https://geoledger-full-orbit.mauro-henaog.workers.dev
**Network:** Stellar Testnet (Protocol 30)

No login, no external SaaS keys, and no wallet extension are required to try it. Judges can open the [Gold Terminal](https://orbit-geoledger.atomauro.com/terminal), create a one-click demo wallet, and sign real Soroban transactions on Testnet.

## Who it is for

- **Gold producers and refiners** who need a verifiable chain from RFID scan to vault lock before any token is minted.
- **Vault custodians and auditors** who publish external reserve attestations and daily traceability roots.
- **Holders, merchants, and payment partners** who transfer gram-denominated gold with transparent, programmable fees.
- **Holders redeeming gold**, who lock GLG in an escrow that either settles (physical delivery or USDC) or refunds them in full after a timelock.

## What the app does

| Page | Purpose |
| --- | --- |
| `/` | Live protocol telemetry read from Stellar Testnet: locked pure gold, external PoR, circulating GLG, solvency ratio, multi-oracle price guard, vault custody and traceability card, 5-way fee pool, redemption escrow ledger, contract IDs, and transaction log. |
| `/terminal` | Gold Terminal: Passkey/instant demo wallet or Stellar Wallets Kit (Freighter, LOBSTR, xBull, Albedo), one-click onboarding, sponsored P2P transfer with fee split, and redemption escrow requests. |
| `/docs` | Architecture, contract IDs, security summary, and Testnet disclosures. |
| `/.well-known/stellar.toml` | SEP-1 metadata for the GLG Testnet asset. |
| `/api/health` | RPC health and ledger check. |
| `/api/protocol/snapshot` | Aggregated on-chain state used by the dashboard. |

## Architecture

```
  Oracles (3x XAU/USD)      External auditor (PoR)      Vault operator / custodian
           |                        |                              |
           v                        v                              v
   +-------------------+   +-------------------+          +-------------------+
   | Reserve Governor  |<->| RFID parcel       |          | Daily trace root  |
   | price guard + PoR |   | custody state     |          | anchored on-chain |
   +---------+---------+   +-------------------+          +-------------------+
             | mint capacity / redemption allowed
             v
   +-------------------+  managed P2P + fee   +-------------------+
   | GLG SAC Controller|--------------------->| Fee pool          |
   | SAC admin for GLG |                      | 20/10/10/10/50    |
   +---------+---------+                      +-------------------+
             | settlement accounting
             v
   +-------------------+  lock GLG   +----------------------+
   | Redemption Escrow |<------------| Holder wallet        |
   | timelock + refund |             | Passkey or kit       |
   +-------------------+             +----------------------+

   Browser -> Cloudflare Worker (Turnstile, rate limits, origin checks, security headers)
           -> builds unsigned XDR -> user signs in browser -> fee-bump sponsor -> Stellar Testnet
```

### Contracts

| Contract | ID |
| --- | --- |
| Reserve Governor | [`CBKQP3LHLKDZS3RZ5ZCBILDUQYT6KASPUH3XRKB3RP4X3SO3W6ZG6RF2`](https://stellar.expert/explorer/testnet/contract/CBKQP3LHLKDZS3RZ5ZCBILDUQYT6KASPUH3XRKB3RP4X3SO3W6ZG6RF2) |
| GLG SAC Controller | [`CDL53BGYFBSTIPX6X442L4VDMUCN4PPLFXOY6SUJWLH4GYUS2VHBSWGM`](https://stellar.expert/explorer/testnet/contract/CDL53BGYFBSTIPX6X442L4VDMUCN4PPLFXOY6SUJWLH4GYUS2VHBSWGM) |
| Redemption Escrow | [`CDGRH5WARZAVP4G55O32NJUWJLXOHLVHHYKN2H7JUGO3JSEZJPVWYSBQ`](https://stellar.expert/explorer/testnet/contract/CDGRH5WARZAVP4G55O32NJUWJLXOHLVHHYKN2H7JUGO3JSEZJPVWYSBQ) |
| GLG Stellar Asset Contract | [`CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M`](https://stellar.expert/explorer/testnet/contract/CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M) |
| GLG issuer (AUTH_REQUIRED, AUTH_REVOCABLE, CLAWBACK) | [`GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK`](https://stellar.expert/explorer/testnet/account/GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK) |

Full deployment data, WASM hashes, and accounts are in [`contracts/deployments/testnet.json`](contracts/deployments/testnet.json).

### Judge flows

1. **Wallet.** Create a one-click demo wallet (a WebAuthn passkey is enrolled when the browser supports it and confirms each signature; otherwise an ephemeral Ed25519 Testnet keypair is kept in session storage), or connect Freighter, LOBSTR, xBull, or Albedo through Stellar Wallets Kit.
2. **Onboarding (`/api/onboarding`).** Friendbot funds the account with Testnet XLM, the holder signs a GLG trustline, the issuer authorizes that trustline (AUTH_REQUIRED compliance step), and the treasury sends 10 GLG.
3. **P2P transfer.** The server builds `transfer_p2p_with_fee` on GlgSacController, the user signs it, and `/api/sponsor` wraps it in a fee-bump transaction paid by the Testnet sponsor. The 0.30% fee goes to the fee pool and is split 20% holders, 10% velocity, 10% producers, 10% merchants, 50% operations.
4. **Redemption.** The server builds `request_redemption` on RedemptionEscrow for physical delivery or USDC settlement, the user signs it, and the sponsored transaction appears in the live escrow ledger.

## Testnet transactions

| Step | Transaction |
| --- | --- |
| deploy reserve governor | [c6e2a74713…](https://stellar.expert/explorer/testnet/tx/c6e2a74713cb4719ec2267937ed9d83b2b8742a9ba5aea4070b57af105b3f7fe) |
| issuer set flags auth required revocable clawback | [efdabc844a…](https://stellar.expert/explorer/testnet/tx/efdabc844a038d030bb63348c5988e45487c47cf62785506103f68ed8c9e4bbd) |
| treasury change trust glg | [83f7cbc1e2…](https://stellar.expert/explorer/testnet/tx/83f7cbc1e2f09c057dc54bad18db03451721dafbd349c602d3ba78a854b52c63) |
| fee pool change trust glg | [ea2282d89e…](https://stellar.expert/explorer/testnet/tx/ea2282d89ebb06e329cfaad4325ab4ad40c9d8002d8e845f0a47f0fd73f71c02) |
| demo user change trust glg | [b70106bae8…](https://stellar.expert/explorer/testnet/tx/b70106bae8488a51965d3f825a1b3269538aaa2d416758dce09a72820531f690) |
| demo merchant change trust glg | [5328084541…](https://stellar.expert/explorer/testnet/tx/5328084541a4ee4de26cd51a2292391d6552638f76e8761f460d696c0efffcd7) |
| issuer authorize treasury trustline | [9574613c3e…](https://stellar.expert/explorer/testnet/tx/9574613c3e6f8c0fed8df2af16d971ea5c7d6372f62fdd97fd0c105f37311823) |
| issuer authorize fee pool trustline | [faf97beac9…](https://stellar.expert/explorer/testnet/tx/faf97beac978257a9857c916c6d6d84b69494bb49c7dfff9ac285835d932ab5b) |
| issuer authorize demo user trustline | [82180f2973…](https://stellar.expert/explorer/testnet/tx/82180f297352bc0e7634d7db0e746d6ba4ae798a120f3a53819dbe10a1427d26) |
| issuer authorize demo merchant trustline | [a4a1f18b95…](https://stellar.expert/explorer/testnet/tx/a4a1f18b9546b0eecbe1fae833b4dd0db9e52e8734b10b01e56da0e2b1b76943) |
| deploy glg sac | [235b627af0…](https://stellar.expert/explorer/testnet/tx/235b627af00d0d6d1e5f119b063a598afd45c9ea9cd53fe409b9ae5e5d8fe55a) |
| deploy glg sac controller | [d7da8ddac8…](https://stellar.expert/explorer/testnet/tx/d7da8ddac8f0e1a2c3d62b403085b5c04cde603db441e5f2f3825b0212daec18) |
| deploy redemption escrow | [c54deacaa2…](https://stellar.expert/explorer/testnet/tx/c54deacaa29b4cd4dd9f6ea437db3d97ae81e83f2edadb3e588260dfb8e404c6) |
| governor set controller | [822c79671e…](https://stellar.expert/explorer/testnet/tx/822c79671e24cf45c7f2fb40b73483b4401d656154990f074682aa41653d2057) |
| controller set reserve governor | [cab64b63fc…](https://stellar.expert/explorer/testnet/tx/cab64b63fc42389d07a56261f427684e219ff5b63123fc62557e8bdc156e7fe6) |
| controller set redemption escrow | [3f8f2f9cca…](https://stellar.expert/explorer/testnet/tx/3f8f2f9ccaf31eb6a0864413fe4ce2eb957a8662486f98e5b39a0a48732180f0) |
| controller set ramp config | [b7f07ae213…](https://stellar.expert/explorer/testnet/tx/b7f07ae2130289d5720f34651fc8b96719daaceab75a1a382f6b62652e6589fc) |
| sac set admin to controller | [2c2169949a…](https://stellar.expert/explorer/testnet/tx/2c2169949acb38d03f7d8ba2f8db89a15820493faa317fcbc396730bd665c753) |
| governor register scan pilot parcel | [436ad2bdce…](https://stellar.expert/explorer/testnet/tx/436ad2bdce0d31b252d4422fe72a2c0c51cf1530970e831da32c7cc5dda91c30) |
| governor confirm assignment | [da88864e64…](https://stellar.expert/explorer/testnet/tx/da88864e642386bb737c2d862747b340a1ca00037e7f7391903ea046b5e0b97e) |
| governor lock pilot parcel | [21432e39d2…](https://stellar.expert/explorer/testnet/tx/21432e39d239d6252850de9446de04782cf6470f22b53852931d74222dee7b82) |
| governor register oracle 1 | [a0a828fce2…](https://stellar.expert/explorer/testnet/tx/a0a828fce2a9a40843eed012c2791438458a13332b77110fa0289af8cf87811b) |
| governor register oracle 2 | [ad0076ea85…](https://stellar.expert/explorer/testnet/tx/ad0076ea85bc70405df0a0136cf0c232fba2f896969bc6a32017b7da39aab344) |
| governor register oracle 3 | [b92bbf7815…](https://stellar.expert/explorer/testnet/tx/b92bbf7815a242f589d90f0a7f838888e51d353e7fc901c60753f8661936be28) |
| governor configure price guard | [3b9867b308…](https://stellar.expert/explorer/testnet/tx/3b9867b308454b85029e92f64e4244c3aa671d9194a50f5df556f1dd739a68af) |
| oracle 1 submit xau usd | [64107f27cc…](https://stellar.expert/explorer/testnet/tx/64107f27cc8ce8cdce69b8438dc84ac90218cae2258b2b89d0a924939cbe6169) |
| oracle 2 submit xau usd | [a485e73de0…](https://stellar.expert/explorer/testnet/tx/a485e73de06e24d1eb29c4b54954358f8c04dd86096b76c4e65aa1c949f4b1ad) |
| oracle 3 submit xau usd | [06b9232f39…](https://stellar.expert/explorer/testnet/tx/06b9232f393c142d78c76614e77f02f300bc77fbae68ae106d8ec02baa480514) |
| governor attest external por | [033be84080…](https://stellar.expert/explorer/testnet/tx/033be840804a4b88e540c2afc49821e5ebfa6e90a7db6dec95b718451ffc4b7b) |
| governor enable external por enforcement | [0e760b22d7…](https://stellar.expert/explorer/testnet/tx/0e760b22d71d0eb477ae4c59ede7eabbce900c47fc9d3a3e0c558f84dc5d962d) |
| governor anchor traceability root co | [63753d01ef…](https://stellar.expert/explorer/testnet/tx/63753d01eff2311a746fa6a48dc553deddf2fad99439725480a38e559df47743) |
| controller authorize system accounts | [889319e998…](https://stellar.expert/explorer/testnet/tx/889319e99802b9e4584543f603e1822cc60024a033c01b166fc23c542414a955) |
| controller mint 500g to treasury | [fc0afc6a43…](https://stellar.expert/explorer/testnet/tx/fc0afc6a43275d643751885824bbbbed92f887190f84de24ecd3c99715ac2851) |
| treasury managed transfer 100g to demo user | [50ac741dca…](https://stellar.expert/explorer/testnet/tx/50ac741dca78ebe6a62b95fd9c07d92c03c576870a5de695efd4b2cb0794c3e1) |
| demo user managed p2p transfer 10g to merchant | [2dd80f5c67…](https://stellar.expert/explorer/testnet/tx/2dd80f5c67578b39ad96fc27ff752de38933a3ccaeb216b5336d1df3572ad6a5) |
| demo user request redemption 20g fulfilled | [0607d5c98e…](https://stellar.expert/explorer/testnet/tx/0607d5c98e4a69b1e2635dbff4d7a0ec26e684b952c59bdfcb55438772ef2a80) |
| vault operator fulfill redemption 1 | [61f59c0b8d…](https://stellar.expert/explorer/testnet/tx/61f59c0b8d62546dfb49c99e30ca7313e8d5c67f5e277355c59d4adf0d8dd138) |
| demo user request redemption 5g open | [3c24cbae3c…](https://stellar.expert/explorer/testnet/tx/3c24cbae3ceec0ff16a112225d30b3cc4f6329d9b1437a259f893d30a1080ad5) |
| issuer set home domain orbit geoledger | [99d8e2add4…](https://stellar.expert/explorer/testnet/tx/99d8e2add4dc43ed3aca1eb26923b4f96f46dab6e95f4bc32601fd4a6487421c) |

Gold Terminal verification runs (December 29, 2026):

| Flow | Transaction |
| --- | --- |
| Judge onboarding: Friendbot funding | [2a9c0d06f8…](https://stellar.expert/explorer/testnet/tx/2a9c0d06f8067be47feb0b87d76eca01c09f0e0d54c9b0adb755575ea3a7b913) |
| Judge onboarding: signed GLG trustline | [11e7e5c4df…](https://stellar.expert/explorer/testnet/tx/11e7e5c4df5903d63c069d935ec67242dfc699b9f854616d9f3fa58f62a4ab9e) |
| Judge onboarding: issuer authorizes trustline | [2c1a7e2c26…](https://stellar.expert/explorer/testnet/tx/2c1a7e2c268866f009cc658ff4e36cd9ce2a6f82f5632ad4e413998500d2f573) |
| Judge onboarding: treasury grants 10 GLG | [312b37c716…](https://stellar.expert/explorer/testnet/tx/312b37c7165dce388534e9988d289a47f9a00b58683f1108765508967702c2e5) |
| Sponsored P2P transfer (inner) | [4f93c46cca…](https://stellar.expert/explorer/testnet/tx/4f93c46cca3f9af5de4e411a5292be5e5b870dc00cda95aa47d543936aae63bb) |
| Sponsored P2P transfer (fee-bump) | [3377b3e71f…](https://stellar.expert/explorer/testnet/tx/3377b3e71f518ea59e13f1c2ff6cd27da45c000b76b4abdefa0a372e6101b1b0) |
| Sponsored redemption #3 request (inner) | [d5ab10399a…](https://stellar.expert/explorer/testnet/tx/d5ab10399a4a92f30245b29b08ece8904cb5cd63b8091b30c45127795fb983cf) |
| Sponsored redemption #3 request (fee-bump) | [f771af857f…](https://stellar.expert/explorer/testnet/tx/f771af857f39d4b8b0d6d72b69aa60618b2aa3f0bb01ec6639d81fc8a2c49d6b) |

## How to run

Requirements: Node.js 20+ (22 recommended). Rust and Stellar CLI are only needed for contract work.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm run dev
```

Open http://localhost:3000. The dashboard reads live Testnet data without any configuration. To enable onboarding and fee sponsorship locally, copy `.env.example` to `.env.local` and add the Testnet issuer, treasury, and sponsor secrets. Without them those endpoints return a clear "not configured" error. Turnstile is skipped locally when `TURNSTILE_SECRET_KEY` is empty and `NODE_ENV=development`.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public Turnstile site key for the widget. |
| `TURNSTILE_SECRET_KEY` | Server-side Turnstile secret. |
| `STELLAR_ISSUER_SECRET` | Testnet GLG issuer, authorizes holder trustlines. |
| `STELLAR_TREASURY_SECRET` | Testnet treasury, sends the 10 GLG starter grant. |
| `STELLAR_SPONSOR_SECRET` | Testnet fee-bump sponsor. |
| `TURNSTILE_HOSTNAMES` | Hostnames accepted from Turnstile siteverify. |
| `ALLOWED_ORIGINS` | Origins allowed to call state-changing API routes. |

### Contracts

```bash
cd contracts
cargo test --workspace --locked
cargo clippy --all-targets -- -D warnings
stellar contract build
```

### Checks

```bash
pnpm run lint
pnpm run typecheck
pnpm test
pnpm run build
```

### Deployment

The live deployment runs on Cloudflare Workers: the Next.js frontend is statically exported and served by the Worker in [`worker/api.ts`](worker/api.ts), which also hosts the API routes and applies security headers. `@opennextjs/cloudflare` remains configured (`pnpm run preview`) for full-server deployments. Secrets are stored as encrypted Worker secrets, and rate-limit and faucet state lives in the `GUARD_KV` namespace.

## Testnet vs live

- **Live on-chain:** all dashboard figures, oracle quotes, fee accounting, escrow records, trustlines, transfers, and redemptions are read from or submitted to Stellar Testnet.
- **Testnet demonstration:** the pilot parcel, oracle operators, auditor, vault operator, and demo merchant are protocol-operated Testnet accounts. No real gold custody, KYC provider, or fiat/USDC settlement runs on Testnet.
- **Passkey demo wallet:** the passkey confirms user presence before signing; the Testnet signing key itself is an ephemeral Ed25519 keypair in session storage, not a passkey-derived smart account.

## Security

See [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md). Summary: `require_auth` on privileged calls, checked arithmetic with `overflow-checks = true`, storage TTL extension, oracle quorum/staleness/deviation breaker, escrow timelock refunds, Cloudflare Turnstile on onboarding and sponsorship, per-IP rate limits, per-address and daily faucet caps, strict origin checks, sponsorship allowlist, and security headers (CSP, HSTS, frame denial, nosniff, Referrer-Policy, Permissions-Policy).

## Hackathon changelog

- **2026-12-29:** Deployed Reserve Governor (multi-oracle price guard), GLG SAC Controller, and Redemption Escrow on Stellar Testnet (Protocol 30); executed oracle, PoR, mint, P2P, and redemption transactions.
- **2026-12-29:** Built the public Next.js dashboard, Gold Terminal with Passkey demo wallet and Stellar Wallets Kit, onboarding, sponsored P2P transfers, and redemption requests.
- **2026-12-29:** Deployed on Cloudflare Workers with Turnstile, rate limiting, and security headers; set the GLG issuer home domain to `orbit-geoledger.atomauro.com`.
- **2026-12-29:** Added Light (default) and Dark themes, RFID custody and traceability details with Explorer links, resilient snapshot loading (KV stale-while-revalidate cache, retries, skeletons), and a live connection status popover in the header.
- **2026-12-29:** Re-ran the 18-point security audit and added a cooldown plus request coalescing for forced snapshot refreshes.

## License

MIT
