import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  LOCALES,
  LOCALE_META,
  fmt,
  getMessages,
  isLocale,
  isRtlLocale,
  parseLocale,
  translateGuardState,
  translateMessage,
  translateNetwork,
  translateParcelState,
  translateRedemptionStatus,
  translateSettlement,
  translateStep,
  translateWalletLabel,
  type Locale,
} from "@/lib/i18n";

const NON_EN = LOCALES.filter((locale) => locale !== "en");

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

function collectStrings(value: unknown, path: string, out: Map<string, string>) {
  if (typeof value === "string") {
    out.set(path, value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, `${path}[${index}]`, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      collectStrings(child, path ? `${path}.${key}` : key, out);
    }
  }
}

describe("locale configuration", () => {
  it("exposes the five supported locales with English as the default", () => {
    expect([...LOCALES]).toEqual(["en", "es", "zh", "pt", "ar"]);
    expect(DEFAULT_LOCALE).toBe("en");
  });

  it.each([
    ["en", "ltr", "en"],
    ["es", "ltr", "es"],
    ["zh", "ltr", "zh-CN"],
    ["pt", "ltr", "pt"],
    ["ar", "rtl", "ar"],
  ] as const)("maps %s to direction %s and html lang %s", (locale, dir, htmlLang) => {
    expect(LOCALE_META[locale].dir).toBe(dir);
    expect(LOCALE_META[locale].htmlLang).toBe(htmlLang);
    expect(isRtlLocale(locale)).toBe(dir === "rtl");
  });

  it.each(["fr", "de", "EN", "ar-SA", "", "rtl", null, undefined])("falls back to English for invalid locale %j", (value) => {
    expect(parseLocale(value as string | null | undefined)).toBe("en");
    expect(isLocale(value)).toBe(false);
  });

  it.each([...LOCALES])("accepts supported locale %s", (locale) => {
    expect(parseLocale(locale)).toBe(locale);
    expect(isLocale(locale)).toBe(true);
    expect(getMessages(locale)).toBe(DICTIONARIES[locale]);
  });

  it("returns the English dictionary when asked for an unknown locale", () => {
    expect(getMessages("xx" as Locale)).toBe(DICTIONARIES.en);
  });
});

describe("translation interpolation", () => {
  it("replaces known placeholders and leaves unknown ones intact", () => {
    expect(fmt("Hello {name}, you have {n} GLG", { name: "Ana", n: 3 })).toBe("Hello Ana, you have 3 GLG");
    expect(fmt("Keep {missing}", {})).toBe("Keep {missing}");
    expect(fmt("No placeholders", { n: 1 })).toBe("No placeholders");
  });

  it("preserves placeholder sets between English and every translation", () => {
    const base = new Map<string, string>();
    collectStrings(DICTIONARIES.en, "", base);
    for (const locale of LOCALES) {
      const translated = new Map<string, string>();
      collectStrings(DICTIONARIES[locale], "", translated);
      for (const [path, source] of base) {
        expect(placeholders(translated.get(path) ?? ""), `${locale}:${path}`).toEqual(placeholders(source));
      }
    }
  });
});

describe("friendly error mapping across locales", () => {
  it.each([...NON_EN])("translates exact server messages for %s", (locale) => {
    const source = "Enter a valid Stellar public address starting with G.";
    const translated = translateMessage(locale, source);
    expect(translated).toBe((DICTIONARIES[locale].serverMessages as Record<string, string>)[source]);
    expect(translated).not.toBe(source);
  });

  it.each([...LOCALES])("keeps English server messages unchanged for %s only when locale is en", (locale) => {
    const source = "Amount must be between 0.000001 and 5 GLG.";
    const translated = translateMessage(locale, source);
    if (locale === "en") expect(translated).toBe(source);
    else expect(translated.length).toBeGreaterThan(0);
  });

  it.each([...NON_EN])("interpolates rate-limit, balance, and status patterns for %s", (locale) => {
    const m = DICTIONARIES[locale];
    expect(translateMessage(locale, "Too many requests. Try again in 1 second.")).toBe(
      fmt(m.patterns.rateSeconds, { n: 1, unit: m.patterns.second }),
    );
    expect(translateMessage(locale, "Too many requests. Try again in 12 seconds.")).toBe(
      fmt(m.patterns.rateSeconds, { n: 12, unit: m.patterns.seconds }),
    );
    expect(translateMessage(locale, "Too many requests. Try again in 1 minute.")).toBe(
      fmt(m.patterns.rateMinutes, { n: 1, unit: m.patterns.minute }),
    );
    expect(translateMessage(locale, "Too many requests. Try again in 4 minutes.")).toBe(
      fmt(m.patterns.rateMinutes, { n: 4, unit: m.patterns.minutes }),
    );
    expect(translateMessage(locale, "Insufficient GLG balance. You have 1.250 GLG available. Enter a smaller amount.")).toBe(
      fmt(m.patterns.insufficient, { amount: "1.250", fee: "" }),
    );
    expect(
      translateMessage(locale, "Insufficient GLG balance. You have 1.250 GLG available and transfers include a fee. Enter a smaller amount."),
    ).toBe(fmt(m.patterns.insufficient, { amount: "1.250", fee: m.patterns.insufficientFee }));
    expect(translateMessage(locale, "Request failed (503). Please try again.")).toBe(fmt(m.patterns.requestFailed, { status: 503 }));
    expect(translateMessage(locale, "Please wait 1 second before trying again.")).toBe(
      fmt(m.patterns.waitSeconds, { n: 1, unit: m.terminal.second }),
    );
    expect(translateMessage(locale, "Please wait 8 seconds before trying again.")).toBe(
      fmt(m.patterns.waitSeconds, { n: 8, unit: m.terminal.seconds }),
    );
  });

  it("returns unknown messages and empty strings unchanged", () => {
    expect(translateMessage("es", "A message that is not catalogued")).toBe("A message that is not catalogued");
    expect(translateMessage("ar", "")).toBe("");
  });
});

describe("domain label translation", () => {
  it.each([...LOCALES])("translates settlement, redemption, parcel, and guard labels for %s", (locale) => {
    const m = DICTIONARIES[locale];
    expect(translateSettlement(locale, "USDC settlement")).toBe(m.redemptions.usdc);
    expect(translateSettlement(locale, "Physical delivery")).toBe(m.redemptions.physical);
    expect(translateSettlement(locale, "Custom rail")).toBe("Custom rail");
    expect(translateRedemptionStatus(locale, "Pending")).toBe(m.redemptions.open);
    expect(translateRedemptionStatus(locale, "Open")).toBe(m.redemptions.open);
    expect(translateRedemptionStatus(locale, "Fulfilled")).toBe(m.redemptions.fulfilled);
    expect(translateRedemptionStatus(locale, "Cancelled")).toBe(m.redemptions.cancelled);
    expect(translateRedemptionStatus(locale, "Unknown")).toBe(m.common.unknown);
    expect(translateParcelState(locale, "Locked in vault")).toBe(m.dashboard.parcelStates.lockedInVault);
    expect(translateParcelState(locale, "Delivered")).toBe(m.dashboard.parcelStates.delivered);
    expect(translateGuardState(locale, "Healthy")).toBe(m.guardStates.healthy);
    expect(translateGuardState(locale, "Oracle divergence")).toBe(m.guardStates.divergence);
    expect(translateGuardState(locale, "Stale quotes")).toBe(m.guardStates.stale);
    expect(translateNetwork(locale, undefined)).toBe(m.common.network);
    expect(translateNetwork(locale, "Stellar Testnet (Protocol 30)")).toBe(m.common.network);
    expect(translateWalletLabel(locale, "Passkey account")).toBe(m.terminal.passkeyAccount);
    expect(translateWalletLabel(locale, "Instant Passkey Account")).toBe(m.terminal.instantPasskey);
    expect(translateWalletLabel(locale, "Stellar wallet")).toBe(m.terminal.stellarWallet);
  });

  it("humanizes unknown deployment steps without leaking internal demo prefixes", () => {
    expect(translateStep("en", "demo_user_open_trustline")).toBe("Holder Open Trustline");
    expect(translateStep("es", "not_a_known_step")).not.toMatch(/demo/i);
  });
});
