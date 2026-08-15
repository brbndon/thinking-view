"use client";

import { useState, type MouseEvent } from "react";
import { copyText } from "@/lib/copy";
import { sessionPrompt, type SessionPromptInput } from "@/lib/prompts";

export function HarvestButton({
  input,
  onCopied,
  stopRowNav = false,
  className = "rounded-lg border border-ember-line/60 bg-ember/10 px-3 py-1 font-mono text-[11px] text-ember transition-colors hover:bg-ember/20",
}: {
  input: SessionPromptInput;
  onCopied?: () => void;
  /** set on the list row so the surrounding <Link> does not navigate */
  stopRowNav?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async (e: MouseEvent<HTMLButtonElement>) => {
    if (stopRowNav) {
      e.preventDefault();
      e.stopPropagation();
    }
    try {
      await copyText(sessionPrompt(input, "harvest"));
      setState("copied");
      onCopied?.();
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 1800);
  };
  return (
    <button
      type="button"
      onClick={copy}
      title="Copy a harvest prompt — paste it into a local agent; it posts the report back"
      className={`${className} ${
        state === "failed" ? "border-err/40 text-err" : state === "copied" ? "border-ok/40 text-ok" : ""
      }`}
    >
      {state === "copied" ? "copied ✓" : state === "failed" ? "copy failed" : "Harvest"}
    </button>
  );
}
