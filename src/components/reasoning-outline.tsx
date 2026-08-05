"use client";

import { useState } from "react";
import type { ParsedEntry } from "@/lib/sessions";
import { entryAnchorId } from "@/lib/filter";
import { ModelBadge } from "./ui";

function firstLine(t: string): string {
  const line = t.split("\n")[0];
  return (line || "(empty)").slice(0, 110);
}

/**
 * Collapsible index of every reasoning block in the current view: first
 * line, model, size. Clicking an item scrolls to that block — a quick way
 * to read the "route" the model took without scrolling the whole session.
 */
export function ReasoningOutline({ entries }: { entries: ParsedEntry[] }) {
  const [open, setOpen] = useState(false);
  const items = entries.filter((e) => e.thinking);
  if (!items.length) return null;

  const jump = (id: string) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById(entryAnchorId(id))
      ?.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      });
  };

  return (
    <div className="mb-6 rounded-lg border border-hairline bg-panel/50">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left"
      >
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ember-dim">
          outline
        </span>
        <span className="font-mono text-[10.5px] text-faint">
          {items.length} reasoning {items.length === 1 ? "block" : "blocks"}
        </span>
        <span className="ml-auto font-mono text-[10.5px] text-faint">
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && (
        <ol className="max-h-72 overflow-y-auto border-t border-hairline px-2 py-1.5">
          {items.map((e, i) => (
            <li key={e.id}>
              <button
                onClick={() => jump(e.id)}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-ink/40"
              >
                <span className="w-5 shrink-0 font-mono text-[10px] text-faint">
                  {i + 1}
                </span>
                <ModelBadge model={e.model ?? "?"} />
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-mute">
                  {firstLine(e.thinking ?? "")}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-faint">
                  {(e.thinking ?? "").length.toLocaleString()}c
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
