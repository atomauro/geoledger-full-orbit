"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, CheckCircle2, Cpu, Fingerprint, Landmark, Nfc, Radio, ShieldCheck, X } from "lucide-react";
import { SecureChip3D } from "@/components/secure-chip-3d";
import { ExplorerLink } from "@/components/ui";
import { TRACEABILITY, explorer } from "@/lib/deployment";
import { shortId } from "@/lib/format";

const STAGES = [
  {
    step: "01",
    title: "Physical Seal & RFID Binding",
    calls: ["scan_rfid"],
    icon: Nfc,
    body: "A tamper-evident UHF RFID / NFC seal is bound to each refined gold parcel. The tag UID, gross weight, fineness (999.9‰), and assay dossier are hashed with SHA-256 into rfid_hash and evidence_hash on ReserveGovernor.",
  },
  {
    step: "02",
    title: "Vault IoT Telemetry & Role-Gated State Machine",
    calls: ["assign_custodian", "lock_in_vault"],
    icon: Radio,
    body: "Vault readers, precision scales, and tamper sensors feed signed custody transitions, each enforced on-chain via require_auth across separate Custodian, Vault Operator, and Auditor keys.",
    flow: ["Scanned", "Assigned", "Locked", "In redemption", "Delivered"],
  },
  {
    step: "03",
    title: "Daily Cryptographic Root & External PoR",
    calls: ["anchor_traceability_root", "record_por"],
    icon: Fingerprint,
    body: "Daily vault telemetry rolls up into a single traceability root hash anchored on Stellar Testnet, cross-checked against an independent External Proof-of-Reserves attestation.",
    anchor: true,
  },
  {
    step: "04",
    title: "Programmable Liquidity Unlock",
    calls: ["GlgSacController", "RedemptionEscrow"],
    icon: Landmark,
    body: "Only locked, RFID-traced, PoR-attested grams unlock GLG minting capacity (1 GLG = 1g fine gold), enabling sponsored P2P transfers, 5-way programmable fee distribution, and timelocked redemptions.",
  },
] as const;

export function IotCustodyBridge() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setActive(0);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="gold-gradient-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-[0_6px_18px_-8px_rgba(181,127,19,0.7)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
      >
        <Nfc aria-hidden className="h-4 w-4" />
        IoT &amp; RFID Custody Bridge
      </button>

      {open &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-6" data-testid="iot-custody-dialog">
            <div className="iot-dialog-backdrop absolute inset-0 bg-scrim backdrop-blur-sm" onClick={close} aria-hidden="true" />
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="iot-dialog-panel relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[1.75rem] border border-[var(--pop-border)] bg-popover text-popover-foreground shadow-[var(--pop-shadow)] sm:max-w-5xl sm:rounded-2xl"
            >
              <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden="true" />
              <header className="relative border-b border-border/70 bg-gradient-to-br from-gold/[0.12] via-transparent to-transparent px-5 pb-5 pt-4 sm:px-7 sm:pt-6">
                <button
                  ref={closeRef}
                  type="button"
                  onClick={close}
                  aria-label="Close IoT & RFID custody bridge"
                  className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                >
                  <X aria-hidden className="h-4 w-4" />
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/10 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-gold">
                  <Cpu aria-hidden className="h-3.5 w-3.5" />
                  Physical-to-Chain Architecture
                </span>
                <h2 id={titleId} className="mt-3 pr-12 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  IoT &amp; RFID On-Chain Value Enablement
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                  GeoLedger bridges physical gold custody to programmable Stellar liquidity: every gram that backs GLG is bound to an RFID seal,
                  advanced through a role-gated vault state machine, and attested on-chain, without trusting off-chain spreadsheets.
                </p>
              </header>

              <div className="scrollbar-thin flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-7 sm:py-5">
                <section className="mb-6 flex flex-col gap-4" aria-label="Vault hardware and secure element">
                  <SecureChip3D />
                  <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-gold">Hardware security elements</p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded-xl border border-border/80 bg-card/60 p-3.5">
                      <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><Cpu aria-hidden className="h-4 w-4 text-gold" />Hardware Secure Element (EAL6+ class)</p>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Generates and seals signing keys inside tamper-resistant silicon; private keys never leave the chip and sign custody attestations directly at the vault edge.</p>
                    </div>
                    <div className="rounded-xl border border-border/80 bg-card/60 p-3.5">
                      <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><Nfc aria-hidden className="h-4 w-4 text-gold" />Tamper-Evident UHF RFID / NFC Seal (EPC Gen2 / ISO 18000-6C)</p>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Binds the physical parcel seal, UID, and assay dossier to <code className="font-mono text-xs text-foreground">rfid_hash</code> and <code className="font-mono text-xs text-foreground">evidence_hash</code> on ReserveGovernor.</p>
                    </div>
                    <div className="rounded-xl border border-border/80 bg-card/60 p-3.5">
                      <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><Radio aria-hidden className="h-4 w-4 text-gold" />Embedded Vault Gateway (MCU · SPI/I2C · LoRa/Cellular)</p>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Reads scale weight and seal integrity over hardware buses, requests a Secure Element signature, and anchors daily traceability roots on Stellar Protocol 30.</p>
                    </div>
                  </div>
                </section>

                <div className="grid gap-2 sm:grid-cols-4" role="tablist" aria-label="Custody pipeline stages">
                  {STAGES.map((stage, index) => (
                    <button
                      key={stage.step}
                      type="button"
                      role="tab"
                      aria-selected={active === index}
                      onClick={() => setActive(index)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                        active === index
                          ? "border-gold/60 bg-gold/10 text-foreground"
                          : "border-border bg-card/60 text-muted-foreground hover:border-gold/40 hover:text-foreground"
                      }`}
                    >
                      <span className="font-mono text-xs font-semibold text-gold">{stage.step}</span>
                      <span className="text-xs font-medium leading-snug">{stage.title}</span>
                    </button>
                  ))}
                </div>

                <ol className="relative mt-5 space-y-3 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-gradient-to-b before:from-gold/60 before:via-gold/30 before:to-gold/10">
                  {STAGES.map((stage, index) => {
                    const Icon = stage.icon;
                    const selected = active === index;
                    return (
                      <li
                        key={stage.step}
                        className={`relative flex gap-4 rounded-xl border p-4 transition-colors ${
                          selected ? "border-gold/50 bg-gold/[0.06]" : "border-border/80 bg-card/50"
                        }`}
                        onMouseEnter={() => setActive(index)}
                      >
                        <span className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-popover text-gold">
                          <Icon aria-hidden className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            <h3 className="text-sm font-semibold text-foreground">
                              <span className="mr-2 font-mono text-xs text-gold">{stage.step}</span>
                              {stage.title}
                            </h3>
                            <span className="flex flex-wrap items-center gap-1.5">
                              {stage.calls.map((call, i) => (
                                <span key={call} className="inline-flex items-center gap-2">
                                  {i > 0 && <ArrowRight aria-hidden className="h-3 w-3 text-muted-foreground" />}
                                  <code className="rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground">{call}</code>
                                </span>
                              ))}
                            </span>
                          </div>
                          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{stage.body}</p>
                          {"flow" in stage && (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              {stage.flow.map((state, i) => (
                                <span key={state} className="inline-flex items-center gap-2">
                                  {i > 0 && <ArrowRight aria-hidden className="h-3 w-3 text-gold/70" />}
                                  <span className="rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 text-[11px] font-medium text-foreground">{state}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          {"anchor" in stage && (
                            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              Daily root anchor transaction
                              <ExplorerLink href={explorer.tx(TRACEABILITY.anchorTx)} branded>
                                {shortId(TRACEABILITY.anchorTx, 8, 6)}
                              </ExplorerLink>
                              <span>on Explorer</span>
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <div className="mt-5 grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-emerald/30 bg-emerald/[0.06] p-4">
                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <CheckCircle2 aria-hidden className="h-4 w-4 text-emerald" />
                      Live today on Stellar Testnet
                    </p>
                    <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-muted-foreground">
                      <li>Full ReserveGovernor custody state machine with SHA-256 RFID and evidence commitments.</li>
                      <li>Daily traceability root anchoring and external PoR enforcement.</li>
                      <li>
                        Verifiable pilot parcel of <span className="font-mono tabular-nums text-foreground">999.999990 g</span>.
                      </li>
                    </ul>
                  </div>
                  <div className="rounded-xl border border-gold/30 bg-gold/[0.06] p-4">
                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <ShieldCheck aria-hidden className="h-4 w-4 text-gold" />
                      Production vault deployment
                    </p>
                    <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-muted-foreground">
                      <li>Industrial EPC Gen2 / ISO 18000-6C UHF RFID portals.</li>
                      <li>Hardware-signed edge gateways with secure-element, LoRa, or cellular telemetry.</li>
                      <li>Accredited vault custodians calling the exact same Soroban Protocol 30 contract entry points deployed today.</li>
                    </ul>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  Live on Testnet vs. production vault hardware: the on-chain custody, attestation, and mint-control logic is live on Stellar Testnet today;
                  industrial reader hardware and custodian integrations connect to those same entry points for production vaults.
                </p>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
