"use client";

import { useState } from "react";
import { approxTokens } from "@/lib/format";
import { THINKING_TRUNCATE_CHARS, truncateText } from "@/lib/filter";
import { Hint } from "./ui";

/**
 * The signature element: a model's inner monologue, rendered as dim ember
 * text behind a collapse affordance. Collapsed by default; expands with a
 * smooth grid-rows transition.
 */
export function ThinkingBlock({
  thinking,
  defaultOpen = false,
  live = false,
  full = false,
}: {
  thinking: string;
  defaultOpen?: boolean;
  live?: boolean;
  /** true = render the whole block; false = cap at THINKING_TRUNCATE_CHARS with a "show full" button */
  full?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [revealed, setRevealed] = useState(false);
  const chars = thinking.length;
  const truncated = !full && !revealed && chars > THINKING_TRUNCATE_CHARS;
  const shown = truncated ? truncateText(thinking, THINKING_TRUNCATE_CHARS) : thinking;
  const hidden = chars - THINKING_TRUNCATE_CHARS;

  return (
    <div
      className={`rounded-lg border transition-colors ${
        open
          ? "border-ember-line/50 bg-ember/[0.04]"
          : "border-ember-line/30 bg-ember/[0.03] hover:bg-ember/[0.06]"
      }`}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left"
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            live ? "animate-pulse-dot bg-ember" : "bg-ember/70"
          }`}
        />
        <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ember-dim">
          Reasoning
        </span>
        <Hint
          focusable={false}
          text="The assistant's private draft thinking — written before the answer. This is the “why” behind what it did."
        />
        <span className="ml-auto font-mono text-[11px] text-faint">
          {chars.toLocaleString()} chars · ~{approxTokens(chars).toLocaleString()} tokens
          {truncated && <span className="ml-1.5 text-ember-dim">· truncated</span>}
        </span>
        <span
          aria-hidden
          className="font-mono text-[11px] text-faint transition-transform duration-200"
          style={{ transform: open ? "rotate(90deg)" : "none" }}
        >
          ▸
        </span>
      </button>
      <div
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden">
          <pre className="max-h-[70vh] overflow-y-auto px-3.5 pb-3.5 pt-0.5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap break-words text-[#d9b088]">
            {shown}
          </pre>
          {open && truncated && (
            <div className="px-3.5 pb-3">
              <button
                onClick={() => setRevealed(true)}
                className="rounded border border-ember-line/40 bg-ember/[0.06] px-2.5 py-1 font-mono text-[10.5px] text-ember-dim transition-colors hover:bg-ember/[0.1]"
              >
                show full reasoning · {hidden.toLocaleString()} more chars
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
