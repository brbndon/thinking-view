"use client";

import { useEffect, useRef, useState } from "react";

const OPTIONS = [90, 100, 110, 125] as const;
const STORAGE_KEY = "tv-ui-scale";
const DEFAULT_SCALE = 110;

/**
 * UI scale picker: 90–125%, applied as CSS `zoom` on <html> (see
 * globals.css). The saved value is applied pre-paint by the root layout
 * script, so this menu only persists changes. Defaults to 110% so the tiny
 * mono labels read comfortably without forcing users to change browser zoom.
 */
export function ScaleMenu() {
  const [open, setOpen] = useState(false);
  // read the persisted preference at init (client-only); the pre-paint
  // script has already applied it to <html>, this just syncs the label
  const [scale, setScale] = useState<number>(() => {
    if (typeof window === "undefined") return DEFAULT_SCALE;
    try {
      const v = Number(localStorage.getItem(STORAGE_KEY));
      return OPTIONS.includes(v as (typeof OPTIONS)[number])
        ? v
        : DEFAULT_SCALE;
    } catch {
      return DEFAULT_SCALE;
    }
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // keep the html attribute in sync with the chosen scale (the pre-paint
  // script covers first paint; this applies changes made here)
  useEffect(() => {
    document.documentElement.dataset.uiScale = String(scale);
  }, [scale]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      if (rootRef.current?.contains(document.activeElement)) {
        triggerRef.current?.focus();
      }
    };
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const apply = (v: number) => {
    setScale(v);
    try {
      localStorage.setItem(STORAGE_KEY, String(v));
    } catch {
      /* keep this session's value even if storage is unavailable */
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        suppressHydrationWarning
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Interface zoom — the site defaults to 110%; your choice is remembered"
        className={`rounded-lg border px-3 py-1 font-mono text-[11px] transition-colors ${
          open
            ? "border-ember-line/60 bg-ember/10 text-ember"
            : "border-hairline bg-panel text-faint hover:text-mute"
        }`}
      >
        zoom {scale}%
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-1.5 w-32 rounded-lg border border-hairline bg-raise p-1 shadow-xl"
        >
          {OPTIONS.map((o) => (
            <button
              key={o}
              role="menuitem"
              onClick={() => apply(o)}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1 text-left font-mono text-[11px] text-mute transition-colors hover:bg-ink/40 hover:text-inktext"
            >
              {o}%
              {scale === o && <span className="text-ember-dim">●</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
