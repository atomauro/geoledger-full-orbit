import { orbitIntroGateScript } from "@/lib/orbit-intro";
export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "geoledger-theme";
export const THEME_COLORS: Record<Theme, string> = {
  light: "#f8f4ea",
  dark: "#0F0F0F",
};

export function parseTheme(value: string | null): Theme {
  return value === "dark" ? "dark" : "light";
}

/** Restores the saved theme before the first paint. */
export const themeInitScript = `(function(){var t="light";try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")t="dark";}catch(e){}var h=document.documentElement;h.classList.toggle("dark",t==="dark");h.classList.toggle("light",t==="light");h.style.colorScheme=t;})();` + orbitIntroGateScript;
