import { describe, expect, it } from "vitest";
import { DICTIONARIES, LOCALES, isRtlLocale, type Locale } from "@/lib/i18n";

function shape(value: unknown, path: string, out: string[], empty: string[]) {
  if (typeof value === "string") {
    out.push(path);
    if (value.trim() === "") empty.push(path);
    return;
  }
  if (Array.isArray(value)) {
    out.push(path + "[]:" + value.length);
    value.forEach((item, i) => shape(item, path + "[" + i + "]", out, empty));
    return;
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      shape((value as Record<string, unknown>)[key], path ? path + "." + key : key, out, empty);
    }
  }
}

describe("i18n dictionaries", () => {
  it("keeps 100% key parity and no empty strings across en, es, zh, pt, ar", () => {
    const base: string[] = [];
    const baseEmpty: string[] = [];
    shape(DICTIONARIES.en, "", base, baseEmpty);
    expect(baseEmpty).toEqual([]);
    expect(base.length).toBeGreaterThan(200);
    for (const locale of LOCALES) {
      const keys: string[] = [];
      const empty: string[] = [];
      shape(DICTIONARIES[locale], "", keys, empty);
      expect(empty, locale).toEqual([]);
      expect(keys, locale).toEqual(base);
    }
  });

  it("marks only Arabic as RTL", () => {
    expect(isRtlLocale("ar")).toBe(true);
    for (const locale of ["en", "es", "zh", "pt"] as Locale[]) {
      expect(isRtlLocale(locale)).toBe(false);
    }
  });
});
