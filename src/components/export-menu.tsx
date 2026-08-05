"use client";

import { useEffect, useRef, useState } from "react";
import type { ParsedSession } from "@/lib/sessions";
import { buildSessionMarkdown, downloadText, slugify } from "@/lib/export";

const ITEMS = [
  {
    kind: "thinking" as const,
    label: "thinking — markdown",
    desc: "every reasoning block, with the prompts that preceded them",
  },
  {
    kind: "transcript" as const,
    label: "transcript — markdown",
    desc: "the full conversation, incl. tool calls and outputs",
  },
];

/**
 * "export" menu: downloads the current view (main branch or all entries,
 * per the on-screen filter) as a Markdown file for reading, sharing, or
 * auditing offline.
 */
export function ExportMenu({
  session,
  all,
}: {
  session: ParsedSession;
  all: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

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

  const doExport = (kind: "thinking" | "transcript") => {
    // the menu item decides the mode — "thinking" always exports the trace,
    // regardless of the on-screen thinking-only toggle
    const md = buildSessionMarkdown(session, {
      all,
      thinkingOnly: kind === "thinking",
    });
    const slug = slugify(session.name ?? session.firstPrompt ?? "session");
    downloadText(`${kind}-${slug}.md`, md);
    setDone(kind);
    window.setTimeout(() => {
      setDone((d) => (d === kind ? null : d));
    }, 1800);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Download this session (or just its reasoning) as a Markdown file"
        className={`rounded-lg border px-3 py-1 font-mono text-[11px] transition-colors ${
          open
            ? "border-ember-line/60 bg-ember/10 text-ember"
            : "border-hairline bg-panel text-faint hover:text-mute"
        }`}
      >
        {done ? "exported ✓" : "export ▾"}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-lg border border-hairline bg-raise p-1 shadow-xl"
        >
          <p className="px-2.5 pb-1 pt-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">
            download · {all ? "all entries" : "main branch"}
          </p>
          {ITEMS.map((it) => (
            <button
              key={it.kind}
              role="menuitem"
              onClick={() => doExport(it.kind)}
              className="flex w-full items-baseline gap-3 rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-ink/40"
            >
              <span className="shrink-0 font-mono text-[11px] text-inktext">
                {it.label}
                {done === it.kind && <span className="ml-1.5 text-ok">✓</span>}
              </span>
              <span className="font-sans text-[11px] leading-snug text-faint">
                {it.desc}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
