"use client";

import { useMemo, useState } from "react";
import type { ParsedEntry } from "@/lib/sessions";
import { computeDivergences } from "@/lib/divergence";
import { entryAnchorId } from "@/lib/filter";
import { Hint } from "./ui";

/**
 * Collapsible map of every abandoned branch in the session: where it
 * forked, how big it was, and whether it was cleanly eliminated
 * (summarized) or silently starved (never resolved). The "fork ↷" button
 * jumps to the moment the assistant left the main path — `onJump` is
 * provided by the page so off-main targets (a branch forked at the very
 * start, where forkId is "") flip to the all-entries view instead of
 * silently no-opping.
 */
export function DivergenceMap({
  entries,
  onJump,
}: {
  entries: ParsedEntry[];
  onJump?: (entryId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const divs = useMemo(() => computeDivergences(entries), [entries]);
  if (!divs.length) return null;

  const jump = (d: { forkId: string; rootId: string }) => {
    const target = d.forkId || d.rootId;
    if (onJump) onJump(target);
    else {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(entryAnchorId(target))?.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      });
    }
  };

  return (
    <div className="mb-6 rounded-lg border border-hairline bg-panel/50">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left"
      >
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ember-dim">
          divergence map
        </span>
        <span className="font-mono text-[10.5px] text-faint">
          {divs.length} abandoned {divs.length === 1 ? "path" : "paths"}
        </span>
        <Hint
          focusable={false}
          text="Every explored path the assistant left behind — where it forked, and whether it was cleanly eliminated (summarized) or silently starved (never resolved)."
        />
        <span className="ml-auto font-mono text-[10.5px] text-faint">
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && (
        <ul className="border-t border-hairline px-2 py-1.5">
          {divs.map((d) => (
            <li
              key={d.rootId}
              className="flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-ink/40"
            >
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.1em] ${
                  d.hasSummary
                    ? "border-ok/40 text-ok"
                    : "border-ember-line/50 text-ember"
                }`}
              >
                {d.hasSummary ? "eliminated" : "starved"}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-mute">
                {d.firstThinking
                  ? d.firstThinking
                  : d.toolNames.length
                    ? `tool · ${d.toolNames.join(", ")}`
                    : "(no reasoning recorded)"}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-faint">
                {d.entries} {d.entries === 1 ? "entry" : "entries"} ·{" "}
                {(d.chars / 1000).toFixed(1)}k
              </span>
              <button
                onClick={() => jump(d)}
                title="Jump to the moment this path forked off"
                className="shrink-0 rounded border border-hairline bg-panel px-1.5 py-0.5 font-mono text-[10px] text-faint transition-colors hover:text-mute"
              >
                fork ↷
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
