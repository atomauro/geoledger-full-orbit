"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTheme } from "./theme-provider";
import { useI18n } from "./locale-provider";

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileHandle {
  reset: () => void;
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function loadScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.turnstile) return resolve();
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Turnstile failed to load")));
    if (!existing) {
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
}

export const Turnstile = forwardRef<TurnstileHandle, { action: string; onToken: (token: string | null) => void }>(
  function Turnstile({ action, onToken }, ref) {
    const { theme } = useTheme();
    const { m, locale } = useI18n();
    const container = useRef<HTMLDivElement>(null);
    const widgetId = useRef<string | null>(null);
    const callback = useRef(onToken);
    const [notice, setNotice] = useState<string | null>(null);
    callback.current = onToken;

    useImperativeHandle(ref, () => ({
      reset: () => {
        if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
        callback.current(null);
      },
    }));

    useEffect(() => {
      if (!SITE_KEY || !container.current) return;
      let cancelled = false;
      loadScript()
        .then(() => {
          if (cancelled || !container.current || !window.turnstile) return;
          widgetId.current = window.turnstile.render(container.current, {
            sitekey: SITE_KEY,
            action,
            theme,
            language: locale === "zh" ? "zh-cn" : locale,
            size: container.current.clientWidth < 300 ? "compact" : "flexible",
            callback: (token: string) => callback.current(token),
            "expired-callback": () => callback.current(null),
            "error-callback": () => callback.current(null),
          });
        })
        .catch(() => {
          if (cancelled) return;
          callback.current(null);
          setNotice(m.turnstile.loadFailed);
        });
      return () => {
        cancelled = true;
        if (widgetId.current && window.turnstile) {
          window.turnstile.remove(widgetId.current);
          widgetId.current = null;
          callback.current(null);
        }
      };
    }, [action, theme, locale, m.turnstile.loadFailed]);

    if (!SITE_KEY) {
      return <p className="text-sm text-muted">{m.turnstile.disabled}</p>;
    }
    return (
      <div>
        <div ref={container} className="min-h-[65px]" />
        {notice && (
          <div role="status" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-warning-soft">
            <p>{notice}</p>
            {widgetId.current && (
              <button type="button" onClick={() => {
                setNotice(null);
                callback.current(null);
                if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
              }} className="min-h-11 rounded-lg border border-border px-3 text-sm text-foreground hover:bg-surface-hover">
                {m.turnstile.retry}
              </button>
            )}
          </div>
        )}
      </div>
    );
  },
);

export const TURNSTILE_ENABLED = Boolean(SITE_KEY);
