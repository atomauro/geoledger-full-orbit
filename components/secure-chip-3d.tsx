"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { RotateCcw } from "lucide-react";

const DEFAULT_VIEW = { x: 56, y: -28 };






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
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ id: number; x: number; y: number; vx: number; vy: number } | null>(null);
  const idleRef = useRef(true);
  const viewRef = useRef(DEFAULT_VIEW);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (idleRef.current && !dragRef.current) {
        setView((v) => ({ x: v.x, y: v.y + dt * 0.012 }));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
    idleRef.current = false;
    setDragging(true);
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const x = Math.max(20, Math.min(80, drag.vx - dy * 0.4));
    setView({ x, y: drag.vy + dx * 0.5 });
  }, []);

  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.id !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    window.setTimeout(() => {
      idleRef.current = true;
    }, 1800);
  }, []);

  const reset = () => {
    setView(DEFAULT_VIEW);
    idleRef.current = true;
  };

  const yMod = ((view.y % 360) + 360) % 360;

  return (
    <div className="pcb-showcase">
      <div
        className={`pcb-scene${dragging ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        role="img"
        aria-label="Interactive 3D model of the vault gateway PCB with a GLG-SE01 secure element and UHF RFID antenna. Drag to rotate."
      >
        <div
          className="pcb-board"
          style={{ transform: `rotateX(${view.x}deg) rotateZ(${yMod}deg)` }}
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

          {/* Raised secure element */}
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
      </div>
      <div className="pcb-controls">
        <span className="pcb-hint">Drag to rotate 3D module</span>
        <button type="button" onClick={reset} className="pcb-reset">
          <RotateCcw aria-hidden className="h-3.5 w-3.5" />
          Reset view
        </button>
      </div>
    </div>
  );
}

