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
| Reserve Governor | [`CAYL2K7RR3LBQKHAWBFSBD3XXJZFI3DYRXVPNMN4CFQAJRT6SVN5GYJM`](https://stellar.expert/explorer/testnet/contract/CAYL2K7RR3LBQKHAWBFSBD3XXJZFI3DYRXVPNMN4CFQAJRT6SVN5GYJM) |
| GLG SAC Controller | [`CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4`](https://stellar.expert/explorer/testnet/contract/CD4TEGVPI3R74LTWHBZWX7MLAD7I5PQZVIA2YEWCVMU23PFWEEPW5UX4) |
| Redemption Escrow | [`CCY7TFZEDORZVEQA3LNQXBZBDICHQLCSCGENX5LUINZTOUI4NP2UELPJ`](https://stellar.expert/explorer/testnet/contract/CCY7TFZEDORZVEQA3LNQXBZBDICHQLCSCGENX5LUINZTOUI4NP2UELPJ) |
| GLG Stellar Asset Contract | [`CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M`](https://stellar.expert/explorer/testnet/contract/CC6CZLJKCWHCVYM42Y7N2OBMG5QJ4JKDB36CLY2CJIBX5YOO4BI2YJ6M) |
| GLG issuer (AUTH_REQUIRED, AUTH_REVOCABLE, CLAWBACK) | [`GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK`](https://stellar.expert/explorer/testnet/account/GA4JGXOM65GO6ILQP42A3SBO7F2PIQHPXRP6NMJ3MO6SZ7VI6OS6KCCK) |

The contracts were redeployed on December 29, 2026 with the Pass 2 security hardening: `RedemptionEscrow::__constructor` now enforces the timelock bounds, and `fulfill_redemption` and `cancel_expired_redemption` follow checks-effects-interactions with an explicit `pending_ug` underflow guard. The earlier DeFi composability upgrade (`get_protocol_health()`, the 24-hour mint cap, and `emergency_pause`) is preserved. The GLG issuer and Stellar Asset Contract are unchanged. Before the SAC admin handover, the previous controller clawed back the GLG supply so the new controller's supply accounting starts clean; the four previously onboarded holders then received their 10 GLG starter grants again from the treasury. The superseded contract IDs are listed under `previousDeployment` and `earlierDeployments` in the deployment manifest.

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
| issuer set home domain orbit geoledger | [99d8e2add4…](https://stellar.expert/explorer/testnet/tx/99d8e2add4dc43ed3aca1eb26923b4f96f46dab6e95f4bc32601fd4a6487421c) |
| deploy reserve governor v2 health oracle | [d1ebe54508…](https://stellar.expert/explorer/testnet/tx/d1ebe54508965adb5a9de51c0afc40d9db5d1f40fd0ad7087401b29797e186a7) |
| deploy glg sac controller v2 mint cap pause | [8e7c1a0979…](https://stellar.expert/explorer/testnet/tx/8e7c1a09799184c56c83b733fcea0f1e3f07937df017a6e5c26704e73ce2271c) |
| deploy redemption escrow v2 | [7ecb2b643e…](https://stellar.expert/explorer/testnet/tx/7ecb2b643eea5e07112be2894eabb62985a84aa82286cac5baaa3ed76c09a584) |
| governor set controller | [807c7bacb8…](https://stellar.expert/explorer/testnet/tx/807c7bacb85bc338193b555450955c092edafd091f16db408cbfb75e8585f08b) |
| controller set reserve governor | [cfa805aa1e…](https://stellar.expert/explorer/testnet/tx/cfa805aa1e0639c54f5482fea89ff4ceb3c8ec0aa8380f2774e20fb5ebe8c7cf) |
| controller set redemption escrow | [e6d3672f29…](https://stellar.expert/explorer/testnet/tx/e6d3672f2977ad20f43e7694a3ee47b93b0080aeef05d9fca23d0bb2a72ad4b4) |
| controller set ramp config | [5af2347620…](https://stellar.expert/explorer/testnet/tx/5af23476208b5a06c2ef0fc06a7144de56d7b7704ee768621496e1f80af21b98) |
| controller set daily mint cap 1000g | [7889224059…](https://stellar.expert/explorer/testnet/tx/7889224059031d705e8207a04311519522a229b201eb004d70737566fff0c8a8) |
| migration clawback demo user | [7e5122c73f…](https://stellar.expert/explorer/testnet/tx/7e5122c73fefb94746a1d9010dc32b97bd7d4d5a01e6bb900fdb513f20b1c3b4) |
| migration clawback onboarded holder 1 | [6b16dccfb4…](https://stellar.expert/explorer/testnet/tx/6b16dccfb4696cda7c34d74e7045cb725224ded1aba1ade01b6119f23791c960) |
| migration clawback treasury | [968d864dce…](https://stellar.expert/explorer/testnet/tx/968d864dce815af7e4281ec7008dfae06390de0b71e74595a7389e49feedba4c) |
| migration clawback onboarded holder 2 | [74b11be1b2…](https://stellar.expert/explorer/testnet/tx/74b11be1b26b6baa8733c8443a1e4dd1bd3568f4b0aa134fea18ec02b3d9b53a) |
| migration clawback fee pool | [0876652896…](https://stellar.expert/explorer/testnet/tx/0876652896503f3c26e906aefc0307153f01a8fbcae4ee3fe18b0f3410e37a55) |
| migration clawback demo merchant | [8fe76cc357…](https://stellar.expert/explorer/testnet/tx/8fe76cc357e63608a8859c88adbbcb33733c0d64fe6f2234455fb4759aa251ae) |
| migration clawback onboarded holder 3 | [f75dff34c8…](https://stellar.expert/explorer/testnet/tx/f75dff34c85e4efdf4b3ddda69a60645f41ca2cbaaf6225f55bd0cd98c8e7412) |
| migration clawback onboarded holder 4 | [51215994ce…](https://stellar.expert/explorer/testnet/tx/51215994ce132ac6d0a1ef9594de47f0edaccbdfb252c8cd95fa75ba47644d96) |
| migration clawback legacy redemption escrow | [04a8b18af3…](https://stellar.expert/explorer/testnet/tx/04a8b18af3eff0ded7de1c5ca5b445773b4bde001f2d0e8e51903a6ed5fc653d) |
| legacy controller handover sac admin to new controller | [9ef1eeb5c1…](https://stellar.expert/explorer/testnet/tx/9ef1eeb5c1bd14b833fc1235346feeb203fbb2e7e7be157353cf4215c1371893) |
| controller authorize system accounts | [340b1c46d4…](https://stellar.expert/explorer/testnet/tx/340b1c46d45aba2edf6360004a493fcdf740ae457df10f6b3fff9c568e2cfcbe) |
| governor register scan pilot parcel | [0d7855f24b…](https://stellar.expert/explorer/testnet/tx/0d7855f24bcdd29f0d863f453fe6581866e77d266e8758b73c69cac74227ea36) |
| governor confirm assignment | [c5646b1971…](https://stellar.expert/explorer/testnet/tx/c5646b1971d3cd1d5442f3293ff41b489602d59dde3df71254df1b83913891be) |
| governor lock pilot parcel | [e3624429d4…](https://stellar.expert/explorer/testnet/tx/e3624429d4837567ee882ac6f03ce8d5060ec7019384b2e2a448d719231b075c) |
| governor register oracle 1 | [ed3196d03f…](https://stellar.expert/explorer/testnet/tx/ed3196d03f35120fe1a3189288f53a6783e8753a289cf3dee76f7426b430c096) |
| governor register oracle 2 | [6bce074be1…](https://stellar.expert/explorer/testnet/tx/6bce074be131585691fda602e7f98ad4095dd1dd7a5ab452b5f7a7a8e75d5bb9) |
| governor register oracle 3 | [fe51b144d6…](https://stellar.expert/explorer/testnet/tx/fe51b144d6ec8dfc30dd4d03c9e71754a9716577c414492d2cad0b8f2cdbee81) |
| governor configure price guard | [6779136ae5…](https://stellar.expert/explorer/testnet/tx/6779136ae549b2f5702d464a9129320e3c3f3c08957c2cdd9a97e76df6f9ea04) |
| governor attest external por | [06cbfb4157…](https://stellar.expert/explorer/testnet/tx/06cbfb4157468c3a99ee775a715e18babb6c7307216e959d3c04e96174830343) |
| governor enable external por enforcement | [f2d4d870b3…](https://stellar.expert/explorer/testnet/tx/f2d4d870b3e73c246a2ed9ec32dcaf00d087100590ef70980a5a68ba0883fb98) |
| governor anchor traceability root co | [0bdf12c2c8…](https://stellar.expert/explorer/testnet/tx/0bdf12c2c806f2922804c45d76a1da84c8f8f67cce371aec9a1e9b8258658a58) |
| oracle 1 submit xau usd | [65331d7d41…](https://stellar.expert/explorer/testnet/tx/65331d7d41fd5f5364888e2bf71b1417a4ffee89e232490910c4dd61cd614d6f) |
| oracle 2 submit xau usd | [2b419b8b55…](https://stellar.expert/explorer/testnet/tx/2b419b8b5566aa699c73fce78168cf8a32750c49239a080ce763ad0fd3d906eb) |
| oracle 3 submit xau usd | [94c3e265fd…](https://stellar.expert/explorer/testnet/tx/94c3e265fd34893711b7234a69714897c708402ba775a479747dbdc969e6572e) |
| controller mint 500g to treasury | [66e17b3603…](https://stellar.expert/explorer/testnet/tx/66e17b36037c8b67bf8fbad19eb1341453e7531fdc0bd2cc2f1c1a4acad2e02a) |
| treasury managed transfer 100g to demo user | [8ea05512b4…](https://stellar.expert/explorer/testnet/tx/8ea05512b415be79977c9a4b5c332b22ed542e5587141df0431ff6924a083cb2) |
| demo user managed p2p transfer 10g to merchant | [16de7c3c0e…](https://stellar.expert/explorer/testnet/tx/16de7c3c0e7ce2e5609bbccce5a917729cd58ed2f4cea99cc4d550d81c123491) |
| demo user request redemption 20g fulfilled | [957ee55ba8…](https://stellar.expert/explorer/testnet/tx/957ee55ba886a610debff7e1abc74d7be98aaf3bfeead76c6093fdd63bd424d5) |
| vault operator fulfill redemption 1 | [381ac60d83…](https://stellar.expert/explorer/testnet/tx/381ac60d83fc7118e225ac0191cf62a17fa634f2c16234b3faa41cae3a8f2706) |
| demo user request redemption 5g open | [7b84201c26…](https://stellar.expert/explorer/testnet/tx/7b84201c2621f00fd40725deae2061d69b080f98fa624e2922869f654cf0b691) |
| demo merchant request redemption 2g open | [6bdf226668…](https://stellar.expert/explorer/testnet/tx/6bdf2266689b11c1cdf40c1fbd1cf3bd29498402cb0d3589d75d3add01270c8e) |
| demo user request redemption 2g open | [a6b67123ed…](https://stellar.expert/explorer/testnet/tx/a6b67123ed13c63f5c4885079705541616a17443816ddf6c95c35ba9cf1e32ed) |
| demo merchant request redemption 2g physical open | [96bf5d0f0e…](https://stellar.expert/explorer/testnet/tx/96bf5d0f0ef3eb57b32477580ab13fd13386602615f9fba437f92801066177db) |
| treasury restore 10g grant onboarded holder 1 | [98b64fa63f…](https://stellar.expert/explorer/testnet/tx/98b64fa63f7a4098ded86b3aea4565fae42efdb0946d597f38e5e450293c5583) |
| treasury restore 10g grant onboarded holder 2 | [d97d7ef279…](https://stellar.expert/explorer/testnet/tx/d97d7ef279f50a1cf94c299206fc1f270d6fa23c1ccd828438f629640c3a2f64) |
| treasury restore 10g grant onboarded holder 3 | [078b832c65…](https://stellar.expert/explorer/testnet/tx/078b832c651973fbd2b13ca70ba798bea9a35059cd00c6ac0e3a9236d876a559) |
| treasury restore 10g grant onboarded holder 4 | [820f21c951…](https://stellar.expert/explorer/testnet/tx/820f21c95146fdf4d871e4a3f4f0d4b8785683af2d83c38820b61281902252eb) |
| deploy reserve governor v3 pass2 | [6badc731c2…](https://stellar.expert/explorer/testnet/tx/6badc731c249848f71a27e1a62356c5a6da2dee9a1c95295a489320b77486495) |
| deploy glg sac controller v3 pass2 | [d912513430…](https://stellar.expert/explorer/testnet/tx/d9125134304bfd645ed9776f3caa8690f98b016fa0b065320951b0168408cb82) |
| deploy redemption escrow v3 pass2 | [d55922e592…](https://stellar.expert/explorer/testnet/tx/d55922e5925802a3d680acb46964c220fa7bb9876937fa782c69afac9c7a44a4) |
| governor set controller | [1039123df9…](https://stellar.expert/explorer/testnet/tx/1039123df9c46cb0dff726116dab63fee70dc121a13eaa915950f311f2276b0c) |
| controller set reserve governor | [52e61b2376…](https://stellar.expert/explorer/testnet/tx/52e61b2376cb54d87aa70a0dbde71f83251d9608df0bfcd5fe379782d3a82080) |
| controller set redemption escrow | [b6b2915c7d…](https://stellar.expert/explorer/testnet/tx/b6b2915c7de6e1b3eb5589afe2ac347888fc79752a8f2597257854a948a982c7) |
| controller set ramp config | [41f0675226…](https://stellar.expert/explorer/testnet/tx/41f067522697b977c40fba550d4664470fcda961774730d1625071c4493fc66b) |
| controller set daily mint cap 1000g | [cba9d3957f…](https://stellar.expert/explorer/testnet/tx/cba9d3957fd30906927b9f0414431429a8c457d961da12b724f64459d4b8aa34) |
| migration clawback demo user | [debc7303b5…](https://stellar.expert/explorer/testnet/tx/debc7303b54ea5be48c2b1d5f1a1bc3191073ef61e1005536ae33bf89e3ce152) |
| migration clawback onboarded holder 1 | [7ac5793f63…](https://stellar.expert/explorer/testnet/tx/7ac5793f634a7f5545da83d75ee27cd68e2c3cb8eafaf2c81889dd54e6db074d) |
| migration clawback treasury | [7757d45ab0…](https://stellar.expert/explorer/testnet/tx/7757d45ab06df283dd6f7531999ca410a0a1f216cc493ac0451562567f1afb24) |
| migration clawback onboarded holder 2 | [7dfbf8b026…](https://stellar.expert/explorer/testnet/tx/7dfbf8b026844d0cee89e33689278f36ee041ec0f34b59f7b67ae0493c64fd30) |
| migration clawback fee pool | [41684990f7…](https://stellar.expert/explorer/testnet/tx/41684990f74197120d1cbd8ae2d8a7fe7efda4551c99b564cda230c732ccb0b6) |
| migration clawback demo merchant | [4ed4b2b2ad…](https://stellar.expert/explorer/testnet/tx/4ed4b2b2adbda1fba7a286cc4d7d520e9d8194ec3078990664c078af61ada668) |
| migration clawback onboarded holder 3 | [b22d01da71…](https://stellar.expert/explorer/testnet/tx/b22d01da717bb4a1284670c1febff7455783574eeeae820533e7a1acc3eeed8b) |
| migration clawback onboarded holder 4 | [31336915fb…](https://stellar.expert/explorer/testnet/tx/31336915fb57eaf44cf2e428c35ec4a898dbeb510b5ea41d834103e791b79290) |
| migration clawback previous redemption escrow | [609a7cc0dd…](https://stellar.expert/explorer/testnet/tx/609a7cc0dd439d8c1e8f2963aa5b4ec6826cc242b81e3bf7d1f9c5b0c857cbb5) |
| previous controller handover sac admin to new controller | [adf78243b8…](https://stellar.expert/explorer/testnet/tx/adf78243b89c94f83bc8a3322069b18a277810c227b9de4175329914d829fcc4) |
| controller authorize system accounts | [1b27100dfe…](https://stellar.expert/explorer/testnet/tx/1b27100dfe078da4588bc5e6285995eebee619d9bd034ca4d116f2789d2b9170) |
| governor register scan pilot parcel | [f73b43cefc…](https://stellar.expert/explorer/testnet/tx/f73b43cefca60679b13ae16ec64bec0c7a0a9f6dbd7334f8d04b059ce8ee8f97) |
| governor confirm assignment | [030a81c800…](https://stellar.expert/explorer/testnet/tx/030a81c8001071970d5c1e827b913c51d7dbeab8e164cb4234b8d7f3d188eed5) |
| governor lock pilot parcel | [1fe92f0e75…](https://stellar.expert/explorer/testnet/tx/1fe92f0e75ec713a30a55caeff550864f166ccd43f4315f29a11887dd6c30205) |
| governor register oracle 1 | [da88d0f398…](https://stellar.expert/explorer/testnet/tx/da88d0f398ddabe4d9bf816daa087ae3b2fc5549ae5a2078fdda6300a87e2914) |
| governor register oracle 2 | [615b9c298d…](https://stellar.expert/explorer/testnet/tx/615b9c298debc8c9f4c5a087e2983a986dd39f05ab89463fd4ba84af235f61f0) |
| governor register oracle 3 | [5488bdd82f…](https://stellar.expert/explorer/testnet/tx/5488bdd82f040106b85d59a8432838f00c753d3ec17a0c27be4dd6a34982643f) |
| governor configure price guard | [7fca041be2…](https://stellar.expert/explorer/testnet/tx/7fca041be2491681db0f69dc7226022a24e3b0880d1ca7c20f191c7c2a0d022e) |
| governor attest external por | [5484d9efb0…](https://stellar.expert/explorer/testnet/tx/5484d9efb0090961043064d14c85a56cd31d13847942d1d56f1ed03351489262) |
| governor enable external por enforcement | [800e4c5e7f…](https://stellar.expert/explorer/testnet/tx/800e4c5e7fdfb0d18b63ba087c15fabe3263788ec3e7115e7d6e2d20dc8ae401) |
| governor anchor traceability root co | [3e328c9839…](https://stellar.expert/explorer/testnet/tx/3e328c9839e40decc1f3a4fbe39f3ba3e44e25cfae77fabfadc05cfeaa1bc0b8) |
| oracle 1 submit xau usd | [4fcc7a6451…](https://stellar.expert/explorer/testnet/tx/4fcc7a64513ba735f85c07a4c9c05859702d430fd094993aca0b30df4c28325f) |
| oracle 2 submit xau usd | [5fbea9aae0…](https://stellar.expert/explorer/testnet/tx/5fbea9aae0d61cbbf5c432e78d31c222b396b2fe7b44f98141250d6fe0e32e38) |
| oracle 3 submit xau usd | [dd686d2640…](https://stellar.expert/explorer/testnet/tx/dd686d264002cdb65151755f0501584db1829fe0e65dfd6197b8fc8849ebff7e) |
| controller mint 500g to treasury | [03e23b2fa5…](https://stellar.expert/explorer/testnet/tx/03e23b2fa5a0940c9ec5b96c68441e4819ae13c742859e5c5178f96553714d6b) |
| treasury managed transfer 100g to demo user | [ca0ed5d1b3…](https://stellar.expert/explorer/testnet/tx/ca0ed5d1b37fd4795727b252636b81336564bf1236e5ae4048ddd09ac16eaab0) |
| demo user managed p2p transfer 10g to merchant | [6deb727184…](https://stellar.expert/explorer/testnet/tx/6deb727184eeef6137a6536a2c3ecaa39403fc3efa10e17ed71b09a7965da115) |
| demo user request redemption 20g fulfilled | [1fff42be72…](https://stellar.expert/explorer/testnet/tx/1fff42be72e78035e9441db33b68125e62296bd8e17fd51de763ec3b32edacf2) |
| vault operator fulfill redemption 1 | [8a6c130f52…](https://stellar.expert/explorer/testnet/tx/8a6c130f52a9499a2dd49fd537122a83ab9d3a609fa72de8756596a039cbe9ac) |
| demo user request redemption 5g open | [4656402303…](https://stellar.expert/explorer/testnet/tx/465640230325e36c2e855cced4fd7b500e2bebe3572ef90dbb0e5847f2114746) |
| demo merchant request redemption 2g open | [982bd256e9…](https://stellar.expert/explorer/testnet/tx/982bd256e9ed9d67f24f111ed8dd76f04184d770441ecaf2c1f0030bc3c75c55) |
| demo user request redemption 2g open | [aa72016306…](https://stellar.expert/explorer/testnet/tx/aa720163061aa12662c2796265e0dc0c415d4a802318afda49818b3a3f9de879) |
| demo merchant request redemption 2g physical open | [1bb665c390…](https://stellar.expert/explorer/testnet/tx/1bb665c390b217865e2a80a268bf58d75f1cfd86f97d67075fe0968f9b5e770a) |
| treasury restore 10g grant onboarded holder 1 | [813956a6d1…](https://stellar.expert/explorer/testnet/tx/813956a6d178e60e7cc26de6e6ac68ed3aed650879bf0ca0f9ea15eb8f7d1d67) |
| treasury restore 10g grant onboarded holder 2 | [505324020f…](https://stellar.expert/explorer/testnet/tx/505324020f106dbcd230c64445c79eeafc90a8e926ddcebef17f1fc557df4579) |
| treasury restore 10g grant onboarded holder 3 | [559cae7d01…](https://stellar.expert/explorer/testnet/tx/559cae7d0140f2661e51c1100f6a27bee2de3c7df17b693ffa01da86e07d6c96) |
| treasury restore 10g grant onboarded holder 4 | [3f401d41c9…](https://stellar.expert/explorer/testnet/tx/3f401d41c91251ccd7c71997dc690c71dd550f394afa15843d33ae3787d225f0) |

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
- **2026-12-29:** Pass 2 security hardening: escrow constructor timelock bounds, checks-effects-interactions settlement, validated demo wallet storage, and SHA-pinned CI actions; redeployed all three contracts on Testnet with byte-for-byte WASM verification.

## License

MIT
