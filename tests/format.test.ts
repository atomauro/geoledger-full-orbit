import { describe, expect, it } from "vitest";
import { bytesToHex, formatGrams, formatRatio, formatUsdE7, gramsToUg, shortId } from "@/lib/format";

describe("formatGrams", () => {
  it("formats micrograms as grams", () => {
    expect(formatGrams("999999990")).toBe("999.999990");
    expect(formatGrams(480_000_000n, 2)).toBe("480.00");
    expect(formatGrams(1_000_000_000n, 0)).toBe("1,000");
  });
});

describe("gramsToUg", () => {
  it("parses decimal grams", () => {
    expect(gramsToUg("1")).toBe(1_000_000n);
    expect(gramsToUg("0.5")).toBe(500_000n);
    expect(gramsToUg("2.000001")).toBe(2_000_001n);
  });

  it("rejects invalid input", () => {
    for (const bad of ["", "-1", "1e3", "1.1234567", "abc", "1,5"]) expect(gramsToUg(bad)).toBeNull();
  });
});

describe("prices and ratios", () => {
  it("formats the guarded median price", () => {
    expect(formatUsdE7("26502000000")).toBe("$2,650.20");
  });

  it("computes the solvency ratio", () => {
    expect(formatRatio(999_999_990n, 480_000_000n)).toBe("208.33%");
  });
});

describe("identifiers", () => {
  it("shortens long ids", () => {
    expect(shortId("CDL53BGYFBSTIPX6X442L4VDMUCN4PPLFXOY6SUJWLH4GYUS2VHBSWGM", 4, 4)).toBe("CDL5…SWGM");
  });

  it("converts byte maps to hex", () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe("000fff");
    expect(bytesToHex({ 0: 1, 1: 2 })).toBe("0102");
  });
});
