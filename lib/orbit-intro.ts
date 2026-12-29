export const ORBIT_INTRO_SESSION_KEY = "geoledger-orbit-intro-seen";
export const ORBIT_INTRO_SKIP_CLASS = "orbit-intro-skipped";
export const ORBIT_INTRO_DURATION_MS = 2000;
export const ORBIT_INTRO_EXIT_MS = 720;
export const ORBIT_INTRO_MAX_WAIT_MS = 1600;

export const ORBIT_INTRO_STEPS = [
  "STELLAR TESTNET · PROTOCOL 30",
  "VERIFYING RFID VAULT CUSTODY & POR",
  "SYNCING MULTI-ORACLE XAU/USD GUARD",
  "RESERVES VERIFIED · 1 GLG = 1g FINE GOLD",
] as const;

export interface OrbitIntroInput {
  search: string;
  seen: string | null;
  reducedMotion: boolean;
}

/** `?intro=1` replays the intro on demand, which is handy when recording the demo video. */
export function isForcedOrbitIntro(search: string): boolean {
  try {
    return new URLSearchParams(search).get("intro") === "1";
  } catch {
    return false;
  }
}

/** Plays once per browser session, never when the visitor prefers reduced motion. */
export function shouldPlayOrbitIntro({ search, seen, reducedMotion }: OrbitIntroInput): boolean {
  if (reducedMotion) return false;
  if (isForcedOrbitIntro(search)) return true;
  return seen !== "1";
}

/** Index of the handshake line that matches the current progress. */
export function orbitIntroStep(progress: number): number {
  if (progress >= 0.97) return 3;
  if (progress >= 0.64) return 2;
  if (progress >= 0.3) return 1;
  return 0;
}

/** Eased 0..1 progress for the elapsed intro time. */
export function orbitIntroProgress(elapsedMs: number, durationMs = ORBIT_INTRO_DURATION_MS): number {
  const t = Math.min(1, Math.max(0, elapsedMs / durationMs));
  return 1 - Math.pow(1 - t, 2.2);
}

export function formatOrbitIntroPercent(progress: number): string {
  const value = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  return `${String(value).padStart(2, "0")}%`;
}

/**
 * Static head snippet appended to the theme bootstrap: hides the intro overlay before first paint
 * when it already played this session or the visitor prefers reduced motion.
 */
export const orbitIntroGateScript = `(function(){try{var f=new URLSearchParams(window.location.search).get("intro")==="1";var s=false;try{s=window.sessionStorage.getItem("${ORBIT_INTRO_SESSION_KEY}")==="1";}catch(e){}var r=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;if(r||(!f&&s))document.documentElement.classList.add("${ORBIT_INTRO_SKIP_CLASS}");}catch(e){}})();`;
