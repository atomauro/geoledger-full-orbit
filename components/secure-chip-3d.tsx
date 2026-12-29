"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";

const DEFAULT_VIEW = { x: 54, y: -28 };
const MIN_ZOOM = 0.75;
const MAX_ZOOM = 1.85;
const MIN_PITCH = -65;
const MAX_PITCH = 65;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}






const PINS = Array.from({ length: 8 }, (_, i) => i);

function TraceLayer() {
  return (
    <svg viewBox="0 0 300 200" className="pcb-traces" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pcb-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f4d98a" />
          <stop offset="50%" stopColor="#d4af37" />
          <stop offset="100%" stopColor="#a87c12" />
        </linearGradient>
      </defs>
      {/* UHF RFID meander antenna along the left edge */}
      <path
        d="M22 30 H62 V44 H26 V58 H62 V72 H26 V86 H62 V100 H26 V114 H62 V128 H26 V142 H62 V156 H30"
        fill="none"
        stroke="url(#pcb-gold)"
        strokeWidth="3"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path d="M30 156 V172 H44" fill="none" stroke="url(#pcb-gold)" strokeWidth="2" />
      <text x="20" y="190" className="pcb-label">UHF RFID · EPC GEN2</text>

      {/* Signal traces from antenna and sensors into the secure element */}
      <g fill="none" stroke="url(#pcb-gold)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path className="pcb-pulse" d="M62 72 H96 V84 H118" />
        <path className="pcb-pulse pcb-pulse-2" d="M62 114 H90 V104 H118" />
        <path className="pcb-pulse pcb-pulse-3" d="M196 84 H226 V52 H262" />
        <path className="pcb-pulse pcb-pulse-4" d="M196 112 H232 V150 H270" />
        <path d="M150 62 V36 H186" />
        <path d="M150 134 V166 H112" />
        <path d="M226 52 H226" />
      </g>

      {/* Vias */}
      {[[96, 84], [90, 104], [226, 52], [232, 150], [186, 36], [112, 166], [262, 52], [270, 150]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="3.4" fill="url(#pcb-gold)" />
          <circle cx={x} cy={y} r="1.4" className="pcb-via-hole" />
        </g>
      ))}

      {/* Sensor pads */}
      <g>
        <rect x="254" y="44" width="18" height="16" rx="2" fill="none" stroke="url(#pcb-gold)" strokeWidth="1.4" />
        <rect x="262" y="142" width="18" height="16" rx="2" fill="none" stroke="url(#pcb-gold)" strokeWidth="1.4" />
        <text x="236" y="30" className="pcb-label">SCALE · SEAL</text>
      </g>

      {/* SMD capacitors */}
      {[[104, 150], [124, 150], [206, 160], [206, 30]].map(([x, y]) => (
        <g key={`c-${x}-${y}`}>
          <rect x={x} y={y} width="12" height="6" rx="1" className="pcb-smd" />
          <rect x={x} y={y} width="3" height="6" fill="url(#pcb-gold)" />
          <rect x={x + 9} y={y} width="3" height="6" fill="url(#pcb-gold)" />
        </g>
      ))}

      {/* Mounting holes */}
      {[[14, 14], [286, 14], [14, 186], [286, 186]].map(([x, y]) => (
        <circle key={`h-${x}-${y}`} cx={x} cy={y} r="5" fill="none" stroke="url(#pcb-gold)" strokeWidth="1.6" />
      ))}
      <text x="196" y="190" className="pcb-label">GLG VAULT GATEWAY · REV A</text>
    </svg>
  );
}

export function SecureChip3D() {
  const [view, setView] = useState(DEFAULT_VIEW);
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(DEFAULT_VIEW);
  const zoomRef = useRef(1);
  const autoRef = useRef(true);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ id: number; x: number; y: number; vx: number; vy: number; t: number } | null>(null);
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const inertia = useRef({ x: 0, y: 0 });

  const commitView = (next: { x: number; y: number }) => {
    const clamped = { x: clamp(next.x, MIN_PITCH, MAX_PITCH), y: next.y };
    viewRef.current = clamped;
    setView(clamped);
  };

  const commitZoom = (next: number) => {
    const clamped = clamp(next, MIN_ZOOM, MAX_ZOOM);
    zoomRef.current = clamped;
    setZoom(clamped);
  };

  useEffect(() => {
    autoRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) autoRef.current = false;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(48, now - last);
      last = now;
      const busy = pointers.current.size > 0;
      if (!busy) {
        const spin = inertia.current;
        if (Math.abs(spin.x) > 0.002 || Math.abs(spin.y) > 0.002) {
          commitView({
            x: viewRef.current.x + spin.x * dt,
            y: viewRef.current.y + spin.y * dt,
          });
          const decay = Math.pow(0.94, dt / 16);
          spin.x *= decay;
          spin.y *= decay;
        } else if (autoRef.current && !reduced) {
          commitView({ x: viewRef.current.x, y: viewRef.current.y + dt * 0.014 });
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const direction = event.deltaY > 0 ? -1 : 1;
      commitZoom(zoomRef.current + direction * 0.08);
    };
    scene.addEventListener("wheel", onWheel, { passive: false });
    return () => scene.removeEventListener("wheel", onWheel);
  }, []);

  const pointerDistance = () => {
    const pts = [...pointers.current.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    inertia.current = { x: 0, y: 0 };
    if (pointers.current.size >= 2) {
      drag.current = null;
      pinch.current = { distance: pointerDistance(), zoom: zoomRef.current };
      setDragging(false);
      return;
    }
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      vx: viewRef.current.x,
      vy: viewRef.current.y,
      t: performance.now(),
    };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const distance = pointerDistance();
      if (pinch.current.distance > 0) commitZoom(pinch.current.zoom * (distance / pinch.current.distance));
      return;
    }
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const now = performance.now();
    const dt = Math.max(8, now - active.t);
    const nextY = active.vy + (event.clientX - active.x) * 0.45;
    const nextX = active.vx - (event.clientY - active.y) * 0.38;
    inertia.current = {
      y: (nextY - viewRef.current.y) / dt,
      x: (clamp(nextX, MIN_PITCH, MAX_PITCH) - viewRef.current.x) / dt,
    };
    active.t = now;
    commitView({ x: nextX, y: nextY });
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 1) {
      const [id, point] = [...pointers.current.entries()][0];
      drag.current = { id, x: point.x, y: point.y, vx: viewRef.current.x, vy: viewRef.current.y, t: performance.now() };
      setDragging(true);
      return;
    }
    if (pointers.current.size === 0) {
      drag.current = null;
      setDragging(false);
      if (Math.abs(inertia.current.x) < 0.01) inertia.current.x = 0;
      if (Math.abs(inertia.current.y) < 0.01) inertia.current.y = 0;
    }
  };

  const reset = () => {
    inertia.current = { x: 0, y: 0 };
    commitView(DEFAULT_VIEW);
    commitZoom(1);
    setAutoRotate(true);
    autoRef.current = true;
  };

  return (
    <div className="pcb-showcase">
      <div
        ref={sceneRef}
        className={`pcb-scene${dragging ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        role="img"
        aria-label="Interactive 3D model of the vault gateway PCB with a GLG-SE01 secure element and UHF RFID antenna. Drag to rotate, pinch or scroll to zoom."
      >
        <div
          className="pcb-board"
          style={{ transform: `scale(${zoom}) rotateX(${view.x}deg) rotateY(${view.y}deg)` }}
        >
          <div className="pcb-face pcb-front">
            <TraceLayer />
          </div>
          <div className="pcb-face pcb-back">
            <span className="pcb-back-mark">GEOLEDGER · GLG-GW01</span>
          </div>
          <div className="pcb-edge pcb-edge-top" />
          <div className="pcb-edge pcb-edge-bottom" />
          <div className="pcb-edge pcb-edge-left" />
          <div className="pcb-edge pcb-edge-right" />

          <div className="pcb-chip">
            <div className="pcb-chip-face">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/Imagotipo_dorado.svg" alt="" width={230} height={270} className="pcb-chip-logo" />
              <span className="pcb-chip-name">GLG-SE01</span>
              <span className="pcb-chip-sub">SECURE ELEMENT · EAL6+</span>
            </div>
            <div className="pcb-chip-side pcb-chip-side-top" />
            <div className="pcb-chip-side pcb-chip-side-bottom" />
            <div className="pcb-chip-side pcb-chip-side-left" />
            <div className="pcb-chip-side pcb-chip-side-right" />
            {PINS.map((i) => (
              <span key={`pt-${i}`} className="pcb-pin pcb-pin-top" style={{ left: `${10 + i * 10.3}%` }} />
            ))}
            {PINS.map((i) => (
              <span key={`pb-${i}`} className="pcb-pin pcb-pin-bottom" style={{ left: `${10 + i * 10.3}%` }} />
            ))}
            {PINS.map((i) => (
              <span key={`pl-${i}`} className="pcb-pin pcb-pin-left" style={{ top: `${10 + i * 10.3}%` }} />
            ))}
            {PINS.map((i) => (
              <span key={`pr-${i}`} className="pcb-pin pcb-pin-right" style={{ top: `${10 + i * 10.3}%` }} />
            ))}
          </div>
        </div>

        <div className="pcb-toolbar" onPointerDown={(event) => event.stopPropagation()}>
          <div className="pcb-zoom" role="group" aria-label="Zoom 3D module">
            <button type="button" className="pcb-tool" aria-label="Zoom out" onClick={() => commitZoom(zoomRef.current - 0.15)}>
              <Minus aria-hidden className="h-4 w-4" />
            </button>
            <span className="pcb-zoom-value" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className="pcb-tool" aria-label="Zoom in" onClick={() => commitZoom(zoomRef.current + 0.15)}>
              <Plus aria-hidden className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            className={`pcb-tool pcb-tool-wide${autoRotate ? " is-on" : ""}`}
            aria-pressed={autoRotate}
            onClick={() => setAutoRotate((value) => !value)}
          >
            Auto-rotate
          </button>
          <button type="button" className="pcb-tool pcb-tool-wide" onClick={reset}>
            <RotateCcw aria-hidden className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>
      <p className="pcb-hint">Drag to rotate 3D module · Pinch or scroll to zoom</p>
    </div>
  );
}
