import { DEFAULT_LOCALE, LOCALE_META, type Locale } from "./config";
import { en, type Messages } from "./en";
import { es } from "./es";
import { zh } from "./zh";
import { pt } from "./pt";
import { ar } from "./ar";

export * from "./config";
export type { Messages };

export const DICTIONARIES: Record<Locale, Messages> = { en, es, zh, pt, ar };

export function getMessages(locale: Locale): Messages {
  return DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
}

/** Replaces `{name}` placeholders in a translated template. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Locale currently applied to the document (set before paint by the bootstrap script). */
export function readDocumentLocale(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const value = document.documentElement.getAttribute("data-locale");
  return value && value in LOCALE_META ? (value as Locale) : DEFAULT_LOCALE;
}

/** Translates a server- or client-produced English message, including interpolated variants. */
export function translateMessage(locale: Locale, message: string): string {
  if (locale === "en" || !message) return message;
  const m = getMessages(locale);
  const exact = (m.serverMessages as Record<string, string>)[message];
  if (exact) return exact;

  let match = /^Too many requests\. Try again in (\d+) (second|seconds)\.$/.exec(message);
  if (match) {
    const n = Number(match[1]);
    return fmt(m.patterns.rateSeconds, { n, unit: n === 1 ? m.patterns.second : m.patterns.seconds });
  }
  match = /^Too many requests\. Try again in (\d+) (minute|minutes)\.$/.exec(message);
  if (match) {
    const n = Number(match[1]);
    return fmt(m.patterns.rateMinutes, { n, unit: n === 1 ? m.patterns.minute : m.patterns.minutes });
  }
  match = /^Insufficient GLG balance\. You have ([\d.,]+) GLG available( and transfers include a fee)?\. Enter a smaller amount\.$/.exec(message);
  if (match) {
    return fmt(m.patterns.insufficient, { amount: match[1], fee: match[2] ? m.patterns.insufficientFee : "" });
  }
  match = /^Request failed \((\d+)\)\. Please try again\.$/.exec(message);
  if (match) return fmt(m.patterns.requestFailed, { status: match[1] });
  match = /^Please wait (\d+) (second|seconds) before trying again\.$/.exec(message);
  if (match) {
    const n = Number(match[1]);
    return fmt(m.patterns.waitSeconds, { n, unit: n === 1 ? m.terminal.second : m.terminal.seconds });
  }
  return message;
}

/** Human label for a deployment transaction step. */
export function translateStep(locale: Locale, step: string): string {
  const steps = getMessages(locale).txSteps as Record<string, string>;
  if (steps[step]) return steps[step];
  return step
    .replace(/^demo_user_/, "holder_")
    .replace(/demo/gi, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function translateSettlement(locale: Locale, settlement: string): string {
  const m = getMessages(locale).redemptions;
  if (/usdc/i.test(settlement)) return m.usdc;
  if (/physical/i.test(settlement)) return m.physical;
  return settlement;
}

export function translateRedemptionStatus(locale: Locale, status: string): string {
  const m = getMessages(locale).redemptions;
  if (status === "Pending" || status === "Open") return m.open;
  if (status === "Fulfilled") return m.fulfilled;
  if (status === "Cancelled") return m.cancelled;
  return status === "Unknown" ? getMessages(locale).common.unknown : status;
}

export function translateParcelState(locale: Locale, state: string): string {
  const s = getMessages(locale).dashboard.parcelStates;
  const map: Record<string, string> = {
    Scanned: s.scanned,
    Assigned: s.assigned,
    Locked: s.locked,
    "Locked in vault": s.lockedInVault,
    "In redemption": s.inRedemption,
    Delivered: s.delivered,
    Refined: s.refined,
  };
  return map[state] ?? (state === "Unknown" ? getMessages(locale).common.unknown : state);
}

export function translateGuardState(locale: Locale, state: string): string {
  const g = getMessages(locale).guardStates;
  const map: Record<string, string> = {
    Healthy: g.healthy,
    "Insufficient quorum": g.quorum,
    "Stale quotes": g.stale,
    "Oracle divergence": g.divergence,
  };
  return map[state] ?? (state === "Unknown" ? getMessages(locale).common.unknown : state);
}

export function translateFeeBucket(locale: Locale, key: string, fallback: string): string {
  const f = getMessages(locale).fees as Record<string, string>;
  return f[key] ?? fallback;
}

export function translateNetwork(locale: Locale, network: string | undefined): string {
  if (!network || network === "Stellar Testnet (Protocol 30)") return getMessages(locale).common.network;
  return network;
}

export function translateWalletLabel(locale: Locale, label: string): string {
  const t = getMessages(locale).terminal;
  if (label === "Passkey account") return t.passkeyAccount;
  if (label === "Instant Passkey Account") return t.instantPasskey;
  if (label === "Stellar wallet") return t.stellarWallet;
  return label;
}
