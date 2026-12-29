import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { parseTheme, THEME_STORAGE_KEY, themeInitScript } from "@/lib/theme";

function initialize(stored: string | null, blocked = false) {
  const classes = new Set(["light", "font-geist"]);
  const style: Record<string, string> = {};
  const documentElement = {
    style,
    classList: {
      toggle(name: string, enabled: boolean) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
    },
  };
  runInNewContext(themeInitScript, {
    document: { documentElement },
    localStorage: {
      getItem(key: string) {
        if (blocked) throw new Error("Storage unavailable");
        return key === THEME_STORAGE_KEY ? stored : null;
      },
    },
  });
  return { classes: [...classes].sort(), style };
}

const light = { classes: ["font-geist", "light"], style: { colorScheme: "light" } };
const dark = { classes: ["dark", "font-geist"], style: { colorScheme: "dark" } };

describe("theme initialization", () => {
  it("defaults to the light theme", () => {
    expect(parseTheme(null)).toBe("light");
    expect(initialize(null)).toEqual(light);
  });

  it("restores the saved light theme before hydration", () => {
    expect(parseTheme("light")).toBe("light");
    expect(initialize("light")).toEqual(light);
  });

  it("restores the saved dark theme before hydration", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(initialize("dark")).toEqual(dark);
  });

  it.each(["", "system", "LIGHT", "<script>alert(1)<\/script>"])("falls back to light for an invalid preference: %s", (value) => {
    expect(parseTheme(value)).toBe("light");
    expect(initialize(value)).toEqual(light);
  });

  it("falls back to light when browser storage is unavailable", () => {
    expect(initialize("dark", true)).toEqual(light);
  });
});
