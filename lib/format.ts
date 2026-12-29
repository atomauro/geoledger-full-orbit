export const UG_PER_GRAM = 1_000_000n;

export function toBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}

/** Formats micrograms as grams with a fixed number of decimals. */
export function formatGrams(ug: bigint | string | number, decimals = 6): string {
  const v = toBigInt(ug);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / UG_PER_GRAM;
  const frac = (abs % UG_PER_GRAM).toString().padStart(6, "0").slice(0, decimals);
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${wholeStr}${decimals > 0 ? "." + frac : ""}`;
}

/** Converts a decimal gram string (max 6 decimals) to micrograms. Returns null when invalid. */
export function gramsToUg(input: string): bigint | null {
  const s = input.trim();
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * UG_PER_GRAM + BigInt(frac.padEnd(6, "0"));
}

/** Formats a 7-decimal fixed-point integer as USD. */
export function formatUsdE7(e7: bigint | string | number, decimals = 2): string {
  const v = toBigInt(e7);
  const scale = 10n ** BigInt(7 - decimals);
  const rounded = (v + scale / 2n) / scale;
  const unit = 10n ** BigInt(decimals);
  const whole = (rounded / unit).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (rounded % unit).toString().padStart(decimals, "0");
  return decimals > 0 ? `$${whole}.${frac}` : `$${whole}`;
}

export function formatRatio(numerator: bigint, denominator: bigint): string {
  if (denominator === 0n) return "n/a";
  const bps = (numerator * 1_000_000n) / denominator; // percent with 4 decimals
  const whole = bps / 10_000n;
  const frac = (bps % 10_000n).toString().padStart(4, "0").slice(0, 2);
  return `${whole}.${frac}%`;
}

export function shortId(id: string, head = 6, tail = 6): string {
  if (!id || id.length <= head + tail + 1) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

export function bytesToHex(value: unknown): string {
  if (value instanceof Uint8Array) return Buffer.from(value).toString("hex");
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const bytes = Object.values(value as Record<string, number>);
    return Buffer.from(bytes).toString("hex");
  }
  return "";
}

export function formatTimestamp(secs: bigint | string | number): string {
  const v = Number(toBigInt(secs));
  if (!v) return "—";
  return new Date(v * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}
