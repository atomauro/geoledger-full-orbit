import {
  Asset,
  BASE_FEE,
  Config,

  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { ACCOUNTS, CONTRACTS, GLG_ISSUER, HORIZON_URL, PILOT_PARCEL } from "@/lib/deployment";
import { server } from "./simulate";
import { FEE_BUMP_SURCHARGE_STROOPS } from "./sponsor-policy";
import { AppError, TIMEOUT_MESSAGE, withTimeout } from "@/lib/errors";

Config.setTimeout(20_000);

export const horizon = new Horizon.Server(HORIZON_URL);
export const GLG = new Asset("GLG", GLG_ISSUER);

export const ONBOARDING_GRANT_UG = 10_000_000n; // 10 GLG
export const MAX_DEMO_AMOUNT_UG = 5_000_000n; // 5 GLG per playground action

export interface HolderStatus {
  exists: boolean;
  xlmBalance: string;
  hasTrustline: boolean;
  authorized: boolean;
  glgBalance: string;
}

export async function holderStatus(address: string): Promise<HolderStatus> {
  try {
    const account = await withTimeout(horizon.loadAccount(address), 20_000);
    const native = account.balances.find((b) => b.asset_type === "native");
    const line = account.balances.find(
      (b) => "asset_code" in b && b.asset_code === "GLG" && "asset_issuer" in b && b.asset_issuer === GLG_ISSUER,
    ) as (Horizon.HorizonApi.BalanceLineAsset & { is_authorized?: boolean }) | undefined;
    return {
      exists: true,
      xlmBalance: native?.balance ?? "0",
      hasTrustline: Boolean(line),
      authorized: Boolean(line?.is_authorized),
      glgBalance: line?.balance ?? "0",
    };
  } catch (err) {
    if (isNotFound(err)) return { exists: false, xlmBalance: "0", hasTrustline: false, authorized: false, glgBalance: "0" };
    throw err;
  }
}

function isNotFound(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "response" in err && (err as { response?: { status?: number } }).response?.status === 404);
}

export async function fundWithFriendbot(address: string): Promise<string | null> {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error("Friendbot funding failed.");
  const body = (await res.json()) as { hash?: string };
  return body.hash ?? null;
}

async function submitClassic(source: Keypair, ops: xdr.Operation[]): Promise<string> {
  const account = await withTimeout(horizon.loadAccount(source.publicKey()), 20_000);
  let builder = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET });
  for (const op of ops) builder = builder.addOperation(op);
  const tx = builder.setTimeout(120).build();
  tx.sign(source);
  const res = await withTimeout(horizon.submitTransaction(tx), 30_000);
  return res.hash;
}

/** Issuer authorizes the holder's GLG trustline (AUTH_REQUIRED compliance step). */
export async function authorizeTrustline(issuerSecret: string, holder: string): Promise<string> {
  const issuer = Keypair.fromSecret(issuerSecret);
  if (issuer.publicKey() !== GLG_ISSUER) throw new Error("Issuer key mismatch.");
  return submitClassic(issuer, [
    Operation.setTrustLineFlags({ trustor: holder, asset: GLG, flags: { authorized: true } }),
  ]);
}

/** Treasury sends the starter GLG grant to an authorized holder. */
export async function sendStarterGrant(treasurySecret: string, holder: string): Promise<string> {
  const treasury = Keypair.fromSecret(treasurySecret);
  if (treasury.publicKey() !== ACCOUNTS.treasury) throw new Error("Treasury key mismatch.");
  return submitClassic(treasury, [Operation.payment({ destination: holder, asset: GLG, amount: "10.0000000" })]);
}

export async function buildTrustlineXdr(source: string): Promise<string> {
  const account = await withTimeout(server.getAccount(source), 15_000);
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: GLG }))
    .setTimeout(300)
    .build()
    .toXDR();
}

export type BuildRequest =
  | { kind: "transfer"; source: string; destination: string; amountUg: bigint }
  | { kind: "redemption"; source: string; amountUg: bigint; settlement: "physical" | "usdc" }
  | { kind: "cancel"; source: string; redemptionId: bigint };

export async function buildSorobanXdr(req: BuildRequest): Promise<string> {
  const account = await withTimeout(server.getAccount(req.source), 15_000);
  const user = nativeToScVal(req.source, { type: "address" });
  let op: xdr.Operation;
  if (req.kind === "transfer") {
    op = new Contract(CONTRACTS.glgSacController).call(
      "transfer_p2p_with_fee",
      user,
      nativeToScVal(req.destination, { type: "address" }),
      nativeToScVal(req.amountUg, { type: "i128" }),
    );
  } else if (req.kind === "redemption") {
    op = new Contract(CONTRACTS.redemptionEscrow).call(
      "request_redemption",
      user,
      nativeToScVal(req.amountUg, { type: "i128" }),
      nativeToScVal(Buffer.from(PILOT_PARCEL.vaultId, "hex"), { type: "bytes" }),
      // SettlementMode is a repr(u32) contract enum, encoded as a u32.
      nativeToScVal(req.settlement === "physical" ? 0 : 1, { type: "u32" }),
    );
  } else {
    op = new Contract(CONTRACTS.redemptionEscrow).call(
      "cancel_expired_redemption",
      user,
      nativeToScVal(req.redemptionId, { type: "u64" }),
    );
  }
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(op)
    .setTimeout(300)
    .build();
  const prepared = await withTimeout(server.prepareTransaction(tx), 15_000);
  return prepared.toXDR();
}

export interface SubmitResult {
  hash: string;
  status: string;
  feeBumpHash?: string;
  returnValue?: string;
}

/** Wraps a user-signed transaction in a fee-bump envelope paid by the sponsor and waits for finality. */
export async function sponsorAndSubmit(inner: Transaction, sponsorSecret: string): Promise<SubmitResult> {
  const sponsor = Keypair.fromSecret(sponsorSecret);
  if (sponsor.publicKey() !== ACCOUNTS.sponsor) throw new Error("Sponsor key mismatch.");
  const innerFee = BigInt(inner.fee);
  const bumpFee = (innerFee + BigInt(FEE_BUMP_SURCHARGE_STROOPS)).toString();
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(sponsor, bumpFee, inner, Networks.TESTNET);
  feeBump.sign(sponsor);

  let sent: Awaited<ReturnType<typeof server.sendTransaction>>;
  try {
    sent = await withTimeout(server.sendTransaction(feeBump), 15_000);
  } catch {
    throw new AppError(TIMEOUT_MESSAGE, { code: "TRANSACTION_PENDING", status: 504, uncertain: true, hash: Buffer.from(feeBump.hash()).toString("hex") });
  }
  if (sent.status === "ERROR") {
    throw new Error(`Submission rejected: ${"see Testnet result"}`);
  }
  const started = Date.now();
  for (let i = 0; i < 30 && Date.now() - started < 45_000; i++) {
    let res: Awaited<ReturnType<typeof server.getTransaction>>;
    try {
      res = await withTimeout(server.getTransaction(sent.hash), 15_000);
    } catch {
      return { hash: sent.hash, feeBumpHash: sent.hash, status: "PENDING" };
    }
    if (res.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
      let returnValue: string | undefined;
      if (res.status === rpc.Api.GetTransactionStatus.SUCCESS && res.returnValue) {
        const native = scValToNative(res.returnValue);
        if (typeof native === "bigint" || typeof native === "number") returnValue = native.toString();
      }
      return {
        hash: res.status === rpc.Api.GetTransactionStatus.SUCCESS ? await innerHash(sent.hash) : sent.hash,
        feeBumpHash: sent.hash,
        status: res.status,
        returnValue,
      };
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { hash: sent.hash, feeBumpHash: sent.hash, status: "PENDING" };
}

/** Resolves the inner transaction hash so explorer links point to the user's operation. */
async function innerHash(feeBumpHash: string): Promise<string> {
  try {
    const record = await withTimeout(horizon.transactions().transaction(feeBumpHash).call(), 5_000);
    return (record as unknown as { inner_transaction?: { hash: string } }).inner_transaction?.hash ?? feeBumpHash;
  } catch {
    return feeBumpHash;
  }
}
