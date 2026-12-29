# GeoLedger Full Orbit

Institutional RWA gold protocol on Stellar. GLG is a regulated Stellar asset (1 GLG = 1 gram of fine gold) whose supply is capped by physically locked, RFID-traced gold. This repository contains the Soroban Protocol 30 contract suite deployed on Stellar Testnet.

## Contracts

| Contract | Purpose |
| --- | --- |
| `reserve-governor` | Parcel lifecycle (scan, refine, assign, lock, redeem, deliver), daily traceability roots, external Proof-of-Reserves attestations, and a multi-oracle XAU/USD price guard. |
| `glg-sac-controller` | SAC admin for GLG. Mints within the reserve cap, runs managed P2P transfers, and accounts fees with a 20/10/10/10/50 split (holders, velocity, producers, merchants, operations). |
| `redemption-escrow` | Holders lock GLG for physical or USDC redemption. The vault operator fulfills with a receipt hash and the escrowed GLG is burned; if the timelock expires first, the holder reclaims 100% of the GLG. |

### Multi-oracle price guard

Registered oracles submit signed XAU/USD quotes through `submit_oracle_price`. `get_guarded_gold_price` returns the median of fresh quotes. The circuit breaker trips when fewer than the configured quorum of quotes are fresh, when quotes are stale, or when the spread between quotes exceeds the configured deviation in basis points. While tripped, `assert_mint_capacity` rejects mints and `assert_redemption_allowed` rejects new redemption requests.

### Redemption escrow

- `request_redemption(user, amount_ug, vault_id, settlement_mode)` transfers GLG from the holder into escrow.
- `fulfill_redemption(operator, redemption_id, receipt_hash)` burns the escrowed GLG and records the settlement in the controller.
- `cancel_expired_redemption(user, redemption_id)` refunds the holder after the timelock.
- `get_redemption`, `list_user_redemptions`, `list_redemptions`, and `get_escrow_stats` expose live state for the frontend.

Amounts are expressed in micrograms (`ug`, 1 g = 1,000,000 ug). The GLG SAC uses Stellar's 7 decimals, so 1 ug = 10 stroops.

## Testnet deployment

See [`contracts/deployments/testnet.json`](contracts/deployments/testnet.json) for contract IDs, WASM hashes, accounts, and every transaction hash with Stellar Expert links.

| Item | ID |
| --- | --- |
| GLG issuer | `GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK` |
| GLG SAC | `CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M` |
| Reserve Governor | `CBKQP3LHLKDZS3RZ5ZCBILDUQYT6KASPUH3XRKB3RP4X3SO3W6ZG6RF2` |
| GLG SAC Controller | `CDL53BGYFBSTIPX6X442L4VDMUCN4PPLFXOY6SUJWLH4GYUS2VHBSWGM` |
| Redemption Escrow | `CDGRH5WARZAVP4G55O32NJUWJLXOHLVHHYKN2H7JUGO3JSEZJPVWYSBQ` |

The GLG issuer uses `AUTH_REQUIRED`, `AUTH_REVOCABLE`, and `AUTH_CLAWBACK_ENABLED`, so each holder trustline is authorized by the issuer after compliance checks.

## Build and test

Requires Rust stable with the `wasm32v1-none` target and Stellar CLI 30.0.1.

```bash
cd contracts
cargo test --workspace
stellar contract build
```

Built with Soroban SDK 30.0.0.

## License

MIT
