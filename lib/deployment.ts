import deployment from "@/contracts/deployments/testnet.json";

export const NETWORK_LABEL = "Stellar Testnet (Protocol 30)";
export const NETWORK_PASSPHRASE = deployment.networkPassphrase;
export const RPC_URL = deployment.rpcUrl;
export const HORIZON_URL = deployment.horizonUrl;

export const CONTRACTS = {
  reserveGovernor: deployment.contracts.reserveGovernor.contractId,
  glgSacController: deployment.contracts.glgSacController.contractId,
  redemptionEscrow: deployment.contracts.redemptionEscrow.contractId,
  glgSac: deployment.asset.sacContractId,
} as const;

export const WASM_HASHES = {
  reserveGovernor: deployment.contracts.reserveGovernor.wasmSha256,
  glgSacController: deployment.contracts.glgSacController.wasmSha256,
  redemptionEscrow: deployment.contracts.redemptionEscrow.wasmSha256,
} as const;

export const ACCOUNTS = deployment.accounts;
export const GLG_ISSUER = deployment.asset.issuer;
export const PILOT_PARCEL = deployment.pilotParcel;
export const TRANSACTIONS = deployment.transactions;

export const TRACEABILITY = {
  jurisdiction: 0,
  jurisdictionLabel: "Colombia",
  dateKey: 20261229,
  anchorTx: "3e328c9839e40decc1f3a4fbe39f3ba3e44e25cfae77fabfadc05cfeaa1bc0b8",
} as const;

export const CUSTOM_DOMAIN = "orbit-geoledger.atomauro.com";
export const WORKERS_DEV_URL = "https://geoledger-full-orbit.mauro-henaog.workers.dev";
export const REPO_URL = "https://github.com/atomauro/geoledger-full-orbit";

export const UG_PER_GRAM = 1_000_000n;
export const STROOPS_PER_UG = 10n;

export const explorer = {
  tx: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
  contract: (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`,
  account: (id: string) => `https://stellar.expert/explorer/testnet/account/${id}`,
  asset: () => `https://stellar.expert/explorer/testnet/asset/GLG-${GLG_ISSUER}`,
};
