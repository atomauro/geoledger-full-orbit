// Classic Stellar operations for the GLG issuance setup on Testnet.
// Reads signing keys from the local Stellar CLI identity store (never committed).
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import * as Stellar from "@stellar/stellar-sdk";

const {
  Horizon, Keypair, TransactionBuilder, Operation, Asset, Networks, BASE_FEE, AuthRequiredFlag,
  AuthRevocableFlag, AuthClawbackEnabledFlag, AuthorizeFlag,
} = Stellar;

const CONFIG = "/workspace/stellar-testnet-keys/stellar-config/identity";
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");

export function keypair(name) {
  const secret = execFileSync(
    "stellar",
    ["keys", "secret", "fo_" + name, "--config-dir", "/workspace/stellar-testnet-keys/stellar-config"],
    { encoding: "utf8" },
  ).trim();
  return Keypair.fromSecret(secret);
}

export function pub(name) {
  return keypair(name).publicKey();
}

export async function submit(sourceName, ops, extraSigners = []) {
  const source = keypair(sourceName);
  const account = await horizon.loadAccount(source.publicKey());
  let tb = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET });
  for (const op of ops) tb = tb.addOperation(op);
  const tx = tb.setTimeout(120).build();
  tx.sign(source, ...extraSigners.map(keypair));
  const res = await horizon.submitTransaction(tx);
  return { hash: res.hash, ledger: res.ledger };
}

export const GLG = () => new Asset("GLG", pub("issuer"));

const log = [];
function record(step, r) {
  log.push({ step, hash: r.hash, ledger: r.ledger, explorer: `https://stellar.expert/explorer/testnet/tx/${r.hash}` });
  console.log(step, r.hash);
}

async function main() {
  const action = process.argv[2];
  const glg = GLG();
  if (action === "issue") {
    record("issuer_set_flags_auth_required_revocable_clawback", await submit("issuer", [
      Operation.setOptions({
        setFlags: AuthRequiredFlag | AuthRevocableFlag | AuthClawbackEnabledFlag,
        homeDomain: "geoledger-oro.vercel.app",
      }),
    ]));
    for (const holder of ["treasury", "fee_pool", "demo_user", "demo_merchant"]) {
      record(`${holder}_change_trust_glg`, await submit(holder, [
        Operation.changeTrust({ asset: glg }),
      ]));
    }
  } else if (action === "authorize") {
    for (const holder of process.argv.slice(3)) {
      record(`issuer_authorize_${holder}_trustline`, await submit("issuer", [
        Operation.setTrustLineFlags({
          trustor: pub(holder),
          asset: glg,
          flags: { authorized: true },
        }),
      ]));
    }
  } else if (action === "trust-contract") {
    // Contract addresses cannot hold classic trustlines; nothing to do.
  }
  const out = "/workspace/stellar-testnet-keys/classic_txs.json";
  const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
  fs.writeFileSync(out, JSON.stringify([...prev, ...log], null, 2));
}

main().catch((e) => {
  console.error(e?.response?.data?.extras?.result_codes ?? e.message ?? e);
  process.exit(1);
});
