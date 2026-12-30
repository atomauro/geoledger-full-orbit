"use client";

import { Keypair, Networks, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { AppError } from "@/lib/errors";

export type WalletKind = "passkey" | "demo" | "kit";

export interface ActiveWallet {
  kind: WalletKind;
  address: string;
  label: string;
}

const STORAGE_KEY = "geoledger.demo.wallet";

interface StoredDemo {
  secret: string;
  credentialId?: string;
  kind: "passkey" | "demo";
}

/** Reads the stored demo wallet, discarding malformed entries or invalid secret seeds. */
function readStored(): StoredDemo | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDemo> | null;
    if (!parsed || typeof parsed.secret !== "string" || !StrKey.isValidEd25519SecretSeed(parsed.secret)) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const kind = parsed.kind === "passkey" ? "passkey" : "demo";
    const credentialId = typeof parsed.credentialId === "string" ? parsed.credentialId : undefined;
    return { secret: parsed.secret, credentialId, kind };
  } catch {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage is unavailable; treat the wallet as absent.
    }
    return null;
  }
}

function toBase64Url(buffer: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

export function restoreDemoWallet(): ActiveWallet | null {
  const stored = readStored();
  if (!stored) return null;
  const kp = Keypair.fromSecret(stored.secret);
  return { kind: stored.kind, address: kp.publicKey(), label: stored.kind === "passkey" ? "Passkey account" : "Instant Passkey Account" };
}


const PASSKEY_PROMPT_TIMEOUT_MS = 65_000;

/** Falls back to an instant Testnet account if the platform passkey prompt never settles. */
function withPasskeyTimeout<T>(promise: Promise<T>): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => resolve(null), PASSKEY_PROMPT_TIMEOUT_MS);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Creates an ephemeral Testnet keypair held in sessionStorage. When the browser supports
 * WebAuthn, a platform passkey is enrolled first and later required to approve signatures.
 */
export async function createDemoWallet(preferPasskey: boolean): Promise<ActiveWallet> {
  let credentialId: string | undefined;
  if (preferPasskey && typeof window !== "undefined" && window.PublicKeyCredential && navigator.credentials) {
    try {
      const credential = (await withPasskeyTimeout(navigator.credentials.create({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rp: { name: "GeoLedger Full Orbit" },
          user: {
            id: crypto.getRandomValues(new Uint8Array(16)),
            name: `account-${Date.now()}@geoledger.testnet`,
            displayName: "GeoLedger Account",
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
          timeout: 60_000,
        },
      }))) as PublicKeyCredential | null;
      if (credential) credentialId = toBase64Url(credential.rawId);
    } catch {
      credentialId = undefined;
    }
  }
  const existing = readStored();
  const kp = existing ? Keypair.fromSecret(existing.secret) : Keypair.random();
  const kind: "passkey" | "demo" = credentialId ? "passkey" : "demo";
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ secret: kp.secret(), credentialId, kind } satisfies StoredDemo));
  return { kind, address: kp.publicKey(), label: kind === "passkey" ? "Passkey account" : "Instant Passkey Account" };
}

export function clearDemoWallet() {
  sessionStorage.removeItem(STORAGE_KEY);
}

async function confirmPasskey(credentialId: string) {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: fromBase64Url(credentialId).buffer as ArrayBuffer }],
      userVerification: "preferred",
      timeout: 60_000,
    },
  });
  if (!assertion) throw new Error("Passkey confirmation was cancelled.");
}

let kitReady: Promise<typeof import("@creit.tech/stellar-wallets-kit").StellarWalletsKit> | null = null;

async function kit() {
  if (!kitReady) {
    kitReady = (async () => {
      const [{ StellarWalletsKit, Networks: KitNetworks }, { FreighterModule }, { LobstrModule }, { xBullModule }, { AlbedoModule }] = await Promise.all([
        import("@creit.tech/stellar-wallets-kit"),
        import("@creit.tech/stellar-wallets-kit/modules/freighter"),
        import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
        import("@creit.tech/stellar-wallets-kit/modules/xbull"),
        import("@creit.tech/stellar-wallets-kit/modules/albedo"),
      ]);
      StellarWalletsKit.init({
        network: KitNetworks.TESTNET,
        modules: [new FreighterModule(), new LobstrModule(), new xBullModule(), new AlbedoModule()],
      });
      return StellarWalletsKit;
    })();
  }
  return kitReady;
}

export async function connectKitWallet(): Promise<ActiveWallet> {
  const k = await kit();
  const { address } = await k.authModal();
  return { kind: "kit", address, label: "Stellar wallet" };
}

export async function disconnectKitWallet() {
  try {
    const k = await kit();
    await k.disconnect();
  } catch {
    // Nothing to disconnect.
  }
}

/** Signs an unsigned Testnet envelope with the active wallet and returns the signed XDR. */
export async function signWithWallet(wallet: ActiveWallet, unsignedXdr: string): Promise<string> {
  try {
    return await signTransaction(wallet, unsignedXdr);
  } catch (err) {
    const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
    const extra = err && typeof err === "object" ? JSON.stringify({
      name: (err as { name?: unknown }).name,
      code: typeof (err as { code?: unknown }).code === "object" ? undefined : (err as { code?: unknown }).code,
    }) : "";
    if (/reject|declin|cancel|denied|dismiss|NotAllowedError|AbortError|4001/i.test(message + " " + extra)) {
      throw new AppError("Signature cancelled. No signed transaction was submitted. Approve the request in your wallet to try again.", { code: "SIGNATURE_REJECTED" });
    }
    if (err instanceof AppError) throw err;
    throw new AppError(message || "Your wallet could not sign the transaction. Reconnect your wallet and try again.", { code: "UNKNOWN" });
  }
}

async function signTransaction(wallet: ActiveWallet, unsignedXdr: string): Promise<string> {
  if (wallet.kind === "kit") {
    const k = await kit();
    const { signedTxXdr } = await k.signTransaction(unsignedXdr, { networkPassphrase: Networks.TESTNET, address: wallet.address });
    return signedTxXdr;
  }
  const stored = readStored();
  if (!stored) throw new Error("Passkey account not found. Create it again.");
  if (stored.credentialId) await confirmPasskey(stored.credentialId);
  const tx = TransactionBuilder.fromXDR(unsignedXdr, Networks.TESTNET);
  tx.sign(Keypair.fromSecret(stored.secret));
  return tx.toXDR();
}
