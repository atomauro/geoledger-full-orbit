import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ORBIT_INTRO_SESSION_KEY,
  ORBIT_INTRO_STEPS,
  formatOrbitIntroPercent,
  isForcedOrbitIntro,
  orbitIntroProgress,
  orbitIntroStep,
  orbitIntroGateScript,
  shouldPlayOrbitIntro,
} from "@/lib/orbit-intro";
import { themeInitScript } from "@/lib/theme";

const root = path.resolve(__dirname, "..");
const gateScript = orbitIntroGateScript;
const component = readFileSync(path.join(root, "components/orbit-preloader.tsx"), "utf8");

function runGate(options: { search?: string; seen?: string | null; reduced?: boolean; blocked?: boolean }) {
  const classes = new Set<string>();
  runInNewContext(gateScript, {
    window: {
      location: { search: options.search ?? "" },
      sessionStorage: {
        getItem(key: string) {
          if (options.blocked) throw new Error("Storage unavailable");
          return key === ORBIT_INTRO_SESSION_KEY ? (options.seen ?? null) : null;
        },
      },
      matchMedia: () => ({ matches: Boolean(options.reduced) }),
    },
    document: {
      documentElement: {
        classList: {
          add(name: string) {
            classes.add(name);
          },
        },
      },
    },
    URLSearchParams,
  });
  return classes.has("orbit-intro-skipped");
}

describe("Full Orbit intro gating", () => {
  it("plays on the first visit of a browser session", () => {
    expect(shouldPlayOrbitIntro({ search: "", seen: null, reducedMotion: false })).toBe(true);
    expect(runGate({})).toBe(false);
  });

  it("does not replay once the session has seen it", () => {
    expect(shouldPlayOrbitIntro({ search: "", seen: "1", reducedMotion: false })).toBe(false);
    expect(runGate({ seen: "1" })).toBe(true);
  });

  it("replays on demand with ?intro=1 even after it was seen", () => {
    expect(isForcedOrbitIntro("?intro=1")).toBe(true);
    expect(isForcedOrbitIntro("?theme=dark&intro=1")).toBe(true);
    expect(isForcedOrbitIntro("?intro=0")).toBe(false);
    expect(shouldPlayOrbitIntro({ search: "?intro=1", seen: "1", reducedMotion: false })).toBe(true);
    expect(runGate({ search: "?intro=1", seen: "1" })).toBe(false);
  });

  it("skips immediately when the visitor prefers reduced motion", () => {
    expect(shouldPlayOrbitIntro({ search: "", seen: null, reducedMotion: true })).toBe(false);
    expect(shouldPlayOrbitIntro({ search: "?intro=1", seen: null, reducedMotion: true })).toBe(false);
    expect(runGate({ reduced: true })).toBe(true);
    expect(runGate({ search: "?intro=1", reduced: true })).toBe(true);
  });

  it("plays when session storage is unavailable", () => {
    expect(runGate({ blocked: true })).toBe(false);
  });
});

describe("Full Orbit intro choreography", () => {
  it("steps through the four handshake lines in order", () => {
    expect(ORBIT_INTRO_STEPS).toHaveLength(4);
    expect([0, 0.2, 0.3, 0.5, 0.64, 0.9, 0.97, 1].map(orbitIntroStep)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it("progresses monotonically from 0 to 1 and formats a two-digit counter", () => {
    const samples = [0, 250, 500, 1000, 1500, 2000, 2500].map((ms) => orbitIntroProgress(ms));
    expect(samples[0]).toBe(0);
    expect(samples.at(-1)).toBe(1);
    for (let i = 1; i < samples.length; i++) expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
    expect(formatOrbitIntroPercent(0)).toBe("00%");
    expect(formatOrbitIntroPercent(0.42)).toBe("42%");
    expect(formatOrbitIntroPercent(1)).toBe("100%");
  });

  it("renders as a fixed overlay without unsafe HTML injection", () => {
    expect(component).not.toContain("dangerouslySetInnerHTML");
    expect(component).toContain("/Imagotipo_negro.svg");
    expect(component).toContain("/Imagotipo_dorado.svg");
    expect(component).toContain('"Escape"');
    expect(gateScript).not.toContain("eval(");
    expect(themeInitScript).toContain(orbitIntroGateScript);
  });
});
