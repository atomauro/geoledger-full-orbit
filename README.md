<div align="center">

<img src="docs/media/banner.svg" alt="GeoLedger Full Orbit" width="100%" />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/Imagotipo_dorado.svg" />
  <source media="(prefers-color-scheme: light)" srcset="public/Imagotipo_negro.svg" />
  <img src="public/Imagotipo_negro.svg" alt="GeoLedger" width="92" />
</picture>

# GeoLedger Full Orbit

**Active institutional RWA settlement, compliance, and DeFi risk-enforcement protocol for physical gold on Stellar.**

1 GLG = 1 gram of fine gold. Issuance, transfer, and redemption are enforced on-chain against locked, RFID-traced bullion.

[![CI](https://github.com/atomauro/geoledger-full-orbit/actions/workflows/ci.yml/badge.svg)](https://github.com/atomauro/geoledger-full-orbit/actions/workflows/ci.yml)
[![Stellar Protocol 30](https://img.shields.io/badge/Stellar-Protocol%2030-0b0a08?logo=stellar&logoColor=white)](https://stellar.org)
[![Soroban SDK 30.0.0](https://img.shields.io/badge/Soroban%20SDK-30.0.0-1a140c)](https://developers.stellar.org/docs/build/smart-contracts)
[![License: MIT](https://img.shields.io/badge/License-MIT-d4af37)](LICENSE)
[![Live App](https://img.shields.io/badge/Live%20App-orbit--geoledger.atomauro.com-b8860b)](https://orbit-geoledger.atomauro.com)
[![Security Audit](https://img.shields.io/badge/Security-Audit-2f6f4e)](SECURITY_AUDIT.md)

[Live application](https://orbit-geoledger.atomauro.com) · [Gold Terminal](https://orbit-geoledger.atomauro.com/terminal) · [Protocol docs](https://orbit-geoledger.atomauro.com/docs) · [SEP-1 stellar.toml](https://orbit-geoledger.atomauro.com/.well-known/stellar.toml)

</div>

## Overview

GeoLedger is an active on-chain protocol for gold settlement, regulated compliance, and downstream DeFi risk. Proof of Reserve is one live input. Soroban contracts enforce how GLG is issued, transferred, and redeemed.

- **Active mint enforcement.** Dual solvency caps and a rolling 24-hour mint ceiling bound issuance before any GLG is minted.
- **Regulated SAC controls.** The GLG Stellar Asset Contract enforces `AUTH_REQUIRED`, `AUTH_REVOCABLE`, and `AUTH_CLAWBACK_ENABLED`.
- **Atomic delivery escrow.** Physical redemptions settle through a 7-day timelocked escrow. Holders can reclaim expired funds, even during a pause.
- **Composable DeFi risk oracle.** Lending pools and DEXs can read protocol health through `get_protocol_health()` before accepting GLG.
- **Vault IoT and RFID custody.** Parcel identity, vault state, and daily traceability roots are anchored on Stellar.

The public application is available in English, Spanish, Simplified Chinese, Portuguese, and Arabic, with full right-to-left layout for Arabic.

## Interface

<p align="center">
  <img src="docs/media/overview-light.png" alt="GeoLedger overview in the light theme, with live reserve KPIs" width="100%" />
</p>

| Dark theme | Gold Terminal |
| --- | --- |
| <img src="docs/media/overview-dark.png" alt="GeoLedger overview in the dark theme" /> | <img src="docs/media/terminal-desktop.png" alt="Gold Terminal console" /> |

| IoT and RFID secure element | Arabic RTL |
| --- | --- |
| <img src="docs/media/architecture-iot-3d.png" alt="IoT and RFID 3D secure element" /> | <img src="docs/media/arabic-rtl-showcase.png" alt="Arabic right-to-left institutional layout" /> |

<p align="center">
  <img src="docs/media/mobile-overview.png" alt="Mobile overview with floating bottom navigation" width="320" />
</p>

<p align="center">
  <img src="docs/media/geoledger-walkthrough.gif" alt="Walkthrough of the overview, themes, Arabic layout, Gold Terminal, and 3D secure element" width="100%" />
</p>

## Architecture

```mermaid
flowchart LR
  subgraph Vault["Vault custody"]
    RFID["IoT / RFID secure element"]
    Audit["External reserve attestation"]
    Oracles["XAU/USD oracle quorum"]
  end

  subgraph Stellar["Stellar Testnet · Protocol 30"]
    Gov["ReserveGovernor"]
    Ctrl["GlgSacController"]
    SAC["GLG SAC"]
    Escrow["RedemptionEscrow"]
  end

  Edge["Cloudflare edge<br/>Turnstile · rate limits · snapshot cache"]
  App["GeoLedger web application"]

  RFID --> Gov
  Audit --> Gov
  Oracles --> Gov
  Gov -->|"mint capacity and redemption guard"| Ctrl
  Ctrl -->|"SAC admin"| SAC
  Escrow -->|"settlement accounting"| Ctrl
  App --> Edge
  Edge --> Stellar
```

### Dual-cap solvency, mint rate limit, and DeFi health

```mermaid
flowchart TD
  Lock["Locked pure gold"] --> Cap{"Required backing ≤ locked reserves<br/>and ≤ external attestation"}
  Price["Fresh oracle quorum"] --> Guard{"Price guard healthy?"}
  Cap -->|yes| Guard
  Cap -->|no| BlockMint["Mint rejected"]
  Guard -->|no| Breaker["Circuit breaker trips<br/>mint and redemption closed"]
  Guard -->|yes| Window{"24h mint window<br/>within daily cap?"}
  Window -->|no| Rate["DailyMintCapExceeded"]
  Window -->|yes| Mint["GLG minted on the SAC"]
  Health["get_protocol_health()"] --> Defi["DeFi venues read can_mint,<br/>can_redeem, por_fresh, breaker_tripped"]
  GovState["ReserveGovernor state"] --> Health
```

### Seven-day timelocked redemption escrow

```mermaid
sequenceDiagram
  participant Holder
  participant Escrow as RedemptionEscrow
  participant Gov as ReserveGovernor
  participant SAC as GLG SAC
  participant Vault as Vault operator

  Holder->>Escrow: request_redemption
  Escrow->>Gov: assert_redemption_allowed
  Holder->>Escrow: GLG locked in escrow
  alt Vault fulfills before expiry
    Vault->>Escrow: fulfill_redemption
    Escrow->>SAC: burn escrowed GLG
    Escrow-->>Holder: settlement receipt
  else Timelock expires
    Holder->>Escrow: cancel_expired_redemption
    Escrow-->>Holder: full GLG refund
  end
```

## Stellar Testnet deployment

| Component | Identifier | WASM SHA-256 |
| --- | --- | --- |
| ReserveGovernor | [`CAYL2K7RR3LBQKHAWBFSBD3XXJZFI3DYRXVPNMN4CFQAJRT6SVN5GYJM`](https://stellar.expert/explorer/testnet/contract/CAYL2K7RR3LBQKHAWBFSBD3XXJZFI3DYRXVPNMN4CFQAJRT6SVN5GYJM) | `e1761440a213a3272b87ebe61bc7ce5299f20129d3a2ac8544dbb55d3e6d16b2` |
| GlgSacController | [`CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4`](https://stellar.expert/explorer/testnet/contract/CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4) | `f6a0aed2a7fb0b63c489cdf82825199d60171245a737176cc288ca4c73967df5` |
| RedemptionEscrow | [`CCY7TFZEDORZVEQA3LNQXBZBDICHQLCSCGENX5LUINZTOUI4NP2UELPJ`](https://stellar.expert/explorer/testnet/contract/CCY7TFZEDORZVEQA3LNQXBZBDICHQLCSCGENX5LUINZTOUI4NP2UELPJ) | `095f2dd3824b543b6805a8cbd42038e63505fd84160ac7762fc1d347a2ebff05` |
| GLG SAC | [`CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M`](https://stellar.expert/explorer/testnet/contract/CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M) | Stellar Asset Contract |
| GLG issuer | [`GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK`](https://stellar.expert/explorer/testnet/account/GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK) | `AUTH_REQUIRED`, `AUTH_REVOCABLE`, `AUTH_CLAWBACK_ENABLED` |

Deployment metadata is recorded in [`contracts/deployments/testnet.json`](contracts/deployments/testnet.json). CI rebuilds the contracts with `stellar contract build --locked` and checks the WASM SHA-256 digests against that record.

## Security and verification

The contracts are reviewed against the Stellar Soroban security guidance, OpenZeppelin Stellar contract guidance, and the Pashov x-ray invariant method. Details are in [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md).

- Privileged entry points require authorization.
- Arithmetic uses checked operations with overflow checks enabled in release builds.
- Oracle quorum, staleness, and deviation trip a circuit breaker that blocks minting and redemption.
- The controller enforces a rolling 24-hour mint cap and an emergency pause that leaves direct SAC transfers available.
- Redemption settlement follows checks-effects-interactions, and holders can reclaim expired escrow.
- The edge layer applies Turnstile, origin checks, rate limits, and security headers.

| Suite | Coverage |
| --- | --- |
| Soroban contracts | 67 Rust tests |
| Web application and APIs | 231 Vitest tests |
| Reproducible WASM | SHA-256 match against the Testnet deployment record |

## Local development

Requirements: Node.js 22, pnpm 10, Rust with the `wasm32v1-none` target, and Stellar CLI 30.0.1.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Verification:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build

cd contracts
cargo fmt --all --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --workspace --locked
stellar contract build --locked
```

## License

MIT

<div align="center">

<img src="public/atomauro-logo.png" alt="Atomauro" width="42" />

Built by [Atomauro](https://atomauro.com)

</div>
