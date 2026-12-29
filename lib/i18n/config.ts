export const LOCALES = ["en", "es", "zh", "pt", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "geoledger_locale";

export const LOCALE_META: Record<Locale, { short: string; native: string; htmlLang: string; dir: "ltr" | "rtl"; intl: string }> = {
  en: { short: "EN", native: "English", htmlLang: "en", dir: "ltr", intl: "en-US" },
  es: { short: "ES", native: "Español", htmlLang: "es", dir: "ltr", intl: "es" },
  zh: { short: "中文", native: "简体中文", htmlLang: "zh-CN", dir: "ltr", intl: "zh-CN" },
  pt: { short: "PT", native: "Português", htmlLang: "pt", dir: "ltr", intl: "pt-BR" },
  ar: { short: "عربي", native: "العربية", htmlLang: "ar", dir: "rtl", intl: "ar" },
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function isRtlLocale(locale: Locale): boolean {
  return LOCALE_META[locale].dir === "rtl";
}

export function parseLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** Restores the saved locale and text direction before the first paint, mirroring the theme bootstrap. */
export const localeInitScript =
  `(function(){var l="en";try{var s=localStorage.getItem("${LOCALE_STORAGE_KEY}");if(["en","es","zh","pt","ar"].indexOf(s)>=0)l=s;}catch(e){}` +
  `var h=document.documentElement;h.lang=l==="zh"?"zh-CN":l;h.dir=l==="ar"?"rtl":"ltr";h.setAttribute("data-locale",l);})();`;
