"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/components/locale-provider";
import { fmt } from "@/lib/i18n";

export type ComplianceFlag = "AUTH_REQUIRED" | "AUTH_REVOCABLE" | "AUTH_CLAWBACK_ENABLED";

export const COMPLIANCE_FLAG_INFO: Record<ComplianceFlag, string> = {
  AUTH_REQUIRED:
    "Issuer must explicitly authorize each account's GLG trustline on-chain before it can receive or transfer GLG (enables protocol-level KYC/AML).",
  AUTH_REVOCABLE: "Issuer can freeze a non-compliant or compromised trustline on-chain without affecting other holders.",
  AUTH_CLAWBACK_ENABLED:
    "Supports regulated asset recovery under compliance or legal orders, matching institutional RWA standards.",
};

const TOOLTIP_WIDTH = 280;
const VIEWPORT_MARGIN = 12;

interface Position {
  left: number;
  top: number;
  placement: "top" | "bottom";
}

export function InfoTooltip({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<Position | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(TOOLTIP_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const height = tipRef.current?.offsetHeight ?? 96;
    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - width - VIEWPORT_MARGIN));
    const spaceAbove = rect.top;
    const placement: Position["placement"] = spaceAbove >= height + 10 + VIEWPORT_MARGIN ? "top" : "bottom";
    const top = placement === "top" ? rect.top - height - 8 : rect.bottom + 8;
    setPos({ left, top, placement });
  }, []);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => updatePosition();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setPinned(false);
      }
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || tipRef.current?.contains(target)) return;
      setOpen(false);
      setPinned(false);
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, updatePosition]);

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };

  const scheduleClose = () => {
    if (pinned) return;
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  };

  return (
    <span
      className={`relative inline-flex align-middle ${className}`}
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (!pinned) setOpen(false);
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          cancelClose();
          if (pinned) {
            setPinned(false);
            setOpen(false);
          } else {
            setPinned(true);
            setOpen(true);
          }
        }}
        className="info-tooltip-trigger"
      >
        <span aria-hidden="true">i</span>
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            className="info-tooltip"
            data-placement={pos?.placement ?? "top"}
            style={{
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              width: Math.min(TOOLTIP_WIDTH, typeof window !== "undefined" ? window.innerWidth - VIEWPORT_MARGIN * 2 : TOOLTIP_WIDTH),
            }}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
          >
            {children}
          </div>,
          document.body,
        )}
    </span>
  );
}

export function ComplianceFlagBadge({ flag, label, className = "" }: { flag: ComplianceFlag; label?: string; className?: string }) {
  const { m } = useI18n();
  return (
    <span className={`compliance-flag ${className}`}>
      <span className="font-mono">{label ?? flag}</span>
      <InfoTooltip label={fmt(m.compliance.about, { flag })}>
        <span className="block font-mono text-[11px] font-semibold tracking-wide text-gold">{flag}</span>
        <span className="mt-1 block">{m.compliance[flag]}</span>
      </InfoTooltip>
    </span>
  );
}
