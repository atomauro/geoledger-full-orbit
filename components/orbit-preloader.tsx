"use client";


import { useI18n } from "@/components/locale-provider";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProtocolSnapshot } from "@/components/protocol-provider";
import {
  ORBIT_INTRO_DURATION_MS,
  ORBIT_INTRO_EXIT_MS,
  ORBIT_INTRO_MAX_WAIT_MS,
  ORBIT_INTRO_SESSION_KEY,
  ORBIT_INTRO_SKIP_CLASS,
  ORBIT_INTRO_STEPS,
  formatOrbitIntroPercent,
  orbitIntroProgress,
  orbitIntroStep,
  shouldPlayOrbitIntro,
} from "@/lib/orbit-intro";

type Phase = "playing" | "exiting" | "done";

const TICKS = Array.from({ length: 72 }, (_, i) => i);
const DIAL_LABELS = [
  { angle: 0, label: "000" },
  { angle: 90, label: "090" },
  { angle: 180, label: "180" },
  { angle: 270, label: "270" },
];

function readSeen(): string | null {
  try {
    return window.sessionStorage.getItem(ORBIT_INTRO_SESSION_KEY);
  } catch {
    return null;
  }
}

function markSeen() {
  try {
    window.sessionStorage.setItem(ORBIT_INTRO_SESSION_KEY, "1");
  } catch {
    // The intro simply plays again next load when storage is unavailable.
  }
}

function OrbitEmblem() {
  return (
    <div className="orbit-intro-emblem" aria-hidden="true">
      <svg viewBox="0 0 400 400" className="orbit-intro-svg" focusable="false">
        <defs>
          <linearGradient id="orbit-gold-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="orbit-stop-a" />
            <stop offset="45%" className="orbit-stop-b" />
            <stop offset="70%" className="orbit-stop-c" />
            <stop offset="100%" className="orbit-stop-a" />
          </linearGradient>
          <linearGradient id="orbit-gold-trail" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" className="orbit-stop-b" stopOpacity="0" />
            <stop offset="100%" className="orbit-stop-b" stopOpacity="1" />
          </linearGradient>
          <radialGradient id="orbit-core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" className="orbit-stop-b" stopOpacity="0.28" />
            <stop offset="100%" className="orbit-stop-b" stopOpacity="0" />
          </radialGradient>
          <filter id="orbit-dot-glow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <circle cx="200" cy="200" r="120" fill="url(#orbit-core-glow)" className="orbit-intro-core" />

        {/* Outer precision dial with engraved degree ticks */}
        <g className="orbit-intro-dial">
          <circle cx="200" cy="200" r="188" className="orbit-stroke-faint" strokeWidth="0.75" fill="none" />
          <circle cx="200" cy="200" r="170" className="orbit-stroke-faint" strokeWidth="0.75" fill="none" />
          {TICKS.map((i) => {
            const major = i % 6 === 0;
            const a = (i * 5 * Math.PI) / 180;
            const r1 = major ? 172 : 179;
            return (
              <line
                key={i}
                x1={200 + Math.cos(a) * r1}
                y1={200 + Math.sin(a) * r1}
                x2={200 + Math.cos(a) * 187}
                y2={200 + Math.sin(a) * 187}
                className={major ? "orbit-stroke-strong" : "orbit-stroke-mid"}
                strokeWidth={major ? 1.4 : 0.7}
              />
            );
          })}
          {DIAL_LABELS.map(({ angle, label }) => {
            const a = ((angle - 90) * Math.PI) / 180;
            return (
              <text
                key={label}
                x={200 + Math.cos(a) * 160}
                y={200 + Math.sin(a) * 160}
                className="orbit-dial-label"
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {label}
              </text>
            );
          })}
          <circle
            cx="200"
            cy="200"
            r="179"
            className="orbit-stroke-gold"
            strokeWidth="1.2"
            fill="none"
            strokeDasharray="2 26"
            opacity="0.9"
          />
        </g>

        {/* Brushed gold ring */}
        <circle cx="200" cy="200" r="146" stroke="url(#orbit-gold-ring)" strokeWidth="2.2" fill="none" className="orbit-intro-draw" />
        <circle cx="200" cy="200" r="139" className="orbit-stroke-faint" strokeWidth="0.6" fill="none" />

        {/* Inner hairline ring with a soft gold shimmer */}
        <g className="orbit-intro-inner">
          <circle cx="200" cy="200" r="104" className="orbit-stroke-gold" strokeWidth="0.8" fill="none" opacity="0.7" />
          <circle
            cx="200"
            cy="200"
            r="104"
            stroke="url(#orbit-gold-ring)"
            strokeWidth="2"
            fill="none"
            strokeDasharray="40 614"
            strokeLinecap="round"
          />
        </g>

        {/* Cardinal markers */}
        {[0, 90, 180, 270].map((deg) => (
          <g key={deg} transform={`rotate(${deg} 200 200)`}>
            <path d="M200 50 L204 58 L200 66 L196 58 Z" className="orbit-fill-gold" />
          </g>
        ))}
      </svg>

      {/* Tilted orbital track with the satellite and its trailing arc */}
      <div className="orbit-intro-tilt" aria-hidden="true">
        <svg viewBox="0 0 400 400" className="orbit-intro-svg" focusable="false">
          <ellipse cx="200" cy="200" rx="186" ry="70" className="orbit-stroke-gold" strokeWidth="1" fill="none" opacity="0.55" />
          <ellipse
            cx="200"
            cy="200"
            rx="186"
            ry="70"
            className="orbit-stroke-faint"
            strokeWidth="0.6"
            fill="none"
            strokeDasharray="1 5"
          />
        </svg>
        <div className="orbit-intro-satellite-track">
          <svg viewBox="0 0 400 400" className="orbit-intro-svg orbit-intro-trail" focusable="false">
            <ellipse
              cx="200"
              cy="200"
              rx="186"
              ry="70"
              stroke="url(#orbit-gold-trail)"
              strokeWidth="2.4"
              fill="none"
              strokeDasharray="150 660"
              strokeDashoffset="150"
              strokeLinecap="round"
              pathLength={810}
            />
          </svg>
          <span className="orbit-intro-satellite" />
        </div>
      </div>

      <div className="orbit-intro-logo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/Imagotipo_negro.svg" alt="" width={230} height={270} className="orbit-intro-logo-img dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/Imagotipo_dorado.svg" alt="" width={230} height={270} className="orbit-intro-logo-img hidden dark:block" />
        <span className="orbit-intro-sheen" />
      </div>
    </div>
  );
}

export function OrbitPreloader() {
  const { m } = useI18n();
  const { data } = useProtocolSnapshot();
  const [phase, setPhase] = useState<Phase>("playing");
  const [progress, setProgress] = useState(0);
  const dataReadyRef = useRef(false);
  const phaseRef = useRef<Phase>("playing");
  const skipRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    dataReadyRef.current = Boolean(data);
  }, [data]);

  const finish = useCallback(() => {
    if (phaseRef.current !== "playing") return;
    phaseRef.current = "exiting";
    markSeen();
    setProgress(1);
    setPhase("exiting");
    window.setTimeout(() => {
      phaseRef.current = "done";
      setPhase("done");
    }, ORBIT_INTRO_EXIT_MS);
  }, []);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const play = shouldPlayOrbitIntro({ search: window.location.search, seen: readSeen(), reducedMotion });
    if (!play) {
      phaseRef.current = "done";
      document.documentElement.classList.add(ORBIT_INTRO_SKIP_CLASS);
      const skipTimer = window.setTimeout(() => setPhase("done"), 0);
      return () => window.clearTimeout(skipTimer);
    }
    document.documentElement.classList.remove(ORBIT_INTRO_SKIP_CLASS);

    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      if (phaseRef.current !== "playing") return;
      const elapsed = now - start;
      if (elapsed < ORBIT_INTRO_DURATION_MS) {
        setProgress(orbitIntroProgress(elapsed));
        frame = requestAnimationFrame(tick);
        return;
      }
      const waitingForData = !dataReadyRef.current && elapsed < ORBIT_INTRO_DURATION_MS + ORBIT_INTRO_MAX_WAIT_MS;
      if (waitingForData) {
        setProgress(0.99);
        frame = requestAnimationFrame(tick);
        return;
      }
      finish();
    };
    frame = requestAnimationFrame(tick);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    skipRef.current?.focus({ preventScroll: true });

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [finish]);

  useEffect(() => {
    if (phase === "done") document.body.style.overflow = "";
  }, [phase]);

  if (phase === "done") return null;

  const step = orbitIntroStep(progress);
  const exiting = phase === "exiting";

  return (
    <div
      className={`orbit-intro${exiting ? " orbit-intro-exiting" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={m.intro.dialog}
      onClick={finish}
      data-testid="orbit-preloader"
    >
      <div className="orbit-intro-curtain" aria-hidden="true">
        <div className="orbit-intro-grid" />
        <div className="orbit-intro-glow" />
        <div className="orbit-intro-vignette" />
      </div>

      <div className="orbit-intro-frame" aria-hidden="true">
        <span className="orbit-intro-corner orbit-intro-corner-tl" />
        <span className="orbit-intro-corner orbit-intro-corner-tr" />
        <span className="orbit-intro-corner orbit-intro-corner-bl" />
        <span className="orbit-intro-corner orbit-intro-corner-br" />
        <span className="orbit-intro-edge orbit-intro-edge-left">{m.intro.edgeLeft}</span>
        <span className="orbit-intro-edge orbit-intro-edge-right">{m.intro.edgeRight}</span>
      </div>

      <div className="orbit-intro-stage">
        <OrbitEmblem />

        <div className="orbit-intro-wordmark">
          <span className="orbit-intro-brand">GEOLEDGER</span>
          <span className="orbit-intro-rule" aria-hidden="true" />
          <span className="orbit-intro-sub">FULL ORBIT</span>
        </div>

        <div className="orbit-intro-telemetry" aria-live="polite">
          <ol>
            {ORBIT_INTRO_STEPS.map((line, index) => (
              <li
                key={line}
                className={index < step ? "is-done" : index === step ? "is-active" : "is-pending"}
                aria-hidden={index !== step}
              >
                <span className="orbit-intro-step-mark" aria-hidden="true">
                  {index < step ? "✓" : index === step ? "›" : "·"}
                </span>
                <span>{m.intro.steps[index] ?? line}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="orbit-intro-progress">
          <div className="orbit-intro-progress-meta">
            <span>{m.intro.handshake}</span>
            <span className="orbit-intro-percent">{formatOrbitIntroPercent(progress)}</span>
          </div>
          <div
            className="orbit-intro-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label={m.intro.loading}
          >
            <span className="orbit-intro-bar-fill" style={{ transform: `scaleX(${progress})` }}>
              <span className="orbit-intro-bar-tip" />
            </span>
          </div>
        </div>
      </div>

      <button
        ref={skipRef}
        type="button"
        className="orbit-intro-skip"
        onClick={(event) => {
          event.stopPropagation();
          finish();
        }}
      >
        {m.intro.skip} <kbd aria-hidden="true">Esc</kbd>
      </button>
    </div>
  );
}
