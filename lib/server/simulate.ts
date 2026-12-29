import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { RPC_URL } from "@/lib/deployment";
import { withTimeout } from "@/lib/errors";

export const server = new rpc.Server(RPC_URL, { timeout: 15_000 });

// Read-only simulations do not need a funded source account.
const READ_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export async function simulateRead<T = unknown>(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<T> {
  const tx = new TransactionBuilder(new Account(READ_SOURCE, "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  const result = await withTimeout(server.simulateTransaction(tx), 15_000);
  if (!rpc.Api.isSimulationSuccess(result) || !result.result) {
    throw new Error(`Simulation failed for ${method}`);
  }
  return scValToNative(result.result.retval) as T;
}
