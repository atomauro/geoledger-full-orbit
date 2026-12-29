"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Snapshot } from "@/lib/snapshot-types";
import {
  POLL_INTERVAL_MS,
  RETRY_BACKOFF_MS,
  isValidSnapshot,
  readStoredSnapshot,
  writeStoredSnapshot,
  type ConnectionStatus,
} from "@/lib/client/snapshot-store";

export interface ProtocolSnapshotState {
  data: Snapshot | null;
  status: ConnectionStatus;
  isRefreshing: boolean;
  clientLatencyMs: number | null;
  lastSyncedAt: string | null;
  error: string | null;
  retryCount: number;
  refresh: (force?: boolean) => Promise<void>;
}

const ProtocolContext = createContext<ProtocolSnapshotState | null>(null);

const FETCH_TIMEOUT_MS = 18_000;

export function ProtocolProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("syncing");
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [clientLatencyMs, setClientLatencyMs] = useState<number | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const dataRef = useRef<Snapshot | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef(0);
  const lastFetchAtRef = useRef(0);
  const mountedRef = useRef(true);
  const fetchRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const fetchSnapshot = useCallback(
    async (force = false) => {
      if (inFlightRef.current && !force) return inFlightRef.current;

      const task = (async () => {
        clearRetryTimer();
        if (mountedRef.current) {
          setIsRefreshing(true);
          if (!dataRef.current) setStatus("syncing");
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();

        try {
          const endpoint = force ? "/api/protocol/snapshot?refresh=1" : "/api/protocol/snapshot";
          const res = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
          if (!res.ok) throw new Error(`Snapshot request failed (${res.status})`);
          const snapshot: unknown = await res.json();
          if (!isValidSnapshot(snapshot)) throw new Error("Snapshot response was malformed");
          const elapsed = Math.max(
            1,
            Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt),
          );

          if (!mountedRef.current) return;
          dataRef.current = snapshot;
          lastFetchAtRef.current = Date.now();
          retryAttemptRef.current = 0;

          writeStoredSnapshot(snapshot);
          setData(snapshot);
          setClientLatencyMs(elapsed);
          setLastSyncedAt(snapshot.meta?.syncedAt ?? snapshot.fetchedAt);
          setError(null);
          setRetryCount(0);
          setStatus(snapshot.meta?.status === "cached" ? "cached" : "live");
        } catch {
          if (!mountedRef.current) return;
          const nextAttempt = retryAttemptRef.current + 1;
          retryAttemptRef.current = nextAttempt;
          setRetryCount(nextAttempt);

          const hasData = dataRef.current !== null;
          setError(
            hasData
              ? "Reconnecting to Stellar Testnet — showing last verified on-chain snapshot."
              : "Connecting to Stellar Testnet took longer than expected.",
          );
          setStatus(hasData && nextAttempt <= RETRY_BACKOFF_MS.length ? "cached" : "degraded");

          const delay = RETRY_BACKOFF_MS[nextAttempt - 1];
          if (delay !== undefined) {
            retryTimerRef.current = setTimeout(() => {
              if (mountedRef.current) void fetchRef.current(false);
            }, delay);
          }
        } finally {
          clearTimeout(timeoutId);
          inFlightRef.current = null;
          if (mountedRef.current) setIsRefreshing(false);
        }
      })();

      inFlightRef.current = task;
      return task;
    },
    [clearRetryTimer],
  );

  useEffect(() => {
    fetchRef.current = fetchSnapshot;
  }, [fetchSnapshot]);

  useEffect(() => {
    mountedRef.current = true;
    queueMicrotask(() => {
      if (!mountedRef.current) return;
      const stored = readStoredSnapshot();
      if (stored) {
        dataRef.current = stored.snapshot;
        setData(stored.snapshot);
        setLastSyncedAt(stored.snapshot.meta?.syncedAt ?? stored.snapshot.fetchedAt);
        setStatus("cached");
      }
      void fetchSnapshot(false);
    });

    const pollId = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void fetchSnapshot(false);
      }
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible" && Date.now() - lastFetchAtRef.current > 15_000) {
        void fetchSnapshot(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      mountedRef.current = false;
      clearInterval(pollId);
      clearRetryTimer();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchSnapshot, clearRetryTimer]);

  return (
    <ProtocolContext.Provider
      value={{
        data,
        status,
        isRefreshing,
        clientLatencyMs,
        lastSyncedAt,
        error,
        retryCount,
        refresh: fetchSnapshot,
      }}
    >
      {children}
    </ProtocolContext.Provider>
  );
}

export function useProtocolSnapshot(): ProtocolSnapshotState {
  const ctx = useContext(ProtocolContext);
  if (!ctx) {
    throw new Error("useProtocolSnapshot must be used within a ProtocolProvider");
  }
  return ctx;
}
