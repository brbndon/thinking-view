"use client";

import { useEffect, useRef, useState } from "react";
import { sessionPrompt, type SessionPromptVariant } from "@/lib/prompts";
import { copyText } from "@/lib/copy";
import { encodeSessionId } from "@/lib/ids";

const VARIANTS: { value: SessionPromptVariant; label: string; desc: string }[] = [
  {
    value: "intent",
    label: "Determine intent",
    desc: "what the user was trying to do — and where things stand",
  },
  {
    value: "postmortem",
    label: "Post-mortem",
    desc: "why the assistant did well or poorly, evidence-cited",
  },
  {
    value: "skill",
    label: "Skill draft",
    desc: "a reusable SKILL.md distilled from this session",
  },
  {
    value: "explain",
    label: "Explain like I'm new",
    desc: "plain-language recap for someone unfamiliar with AI assistants",
  },
  {
    value: "resume",
    label: "Resume this work",
    desc: "current state, next steps, risks — a handoff brief",
  },
  {
    value: "security",
    label: "Security review",
    desc: "exposures, risky actions, vulnerabilities",
  },
  {
    value: "notes",
    label: "Release notes",
    desc: "a changelog-style summary ready to share",
  },
];

export interface PromptMenuProps {
  sessionId: string;
  title: string;
  cwd: string;
  models: string[];
  createdAt: string;
  /** relPath of the session this one was forked from, when there is one */
  parentSession?: string;
}

/**
 * "copy prompt" menu: generates a prompt that hands this session to another
 * agent session. The prompt points the agent at the local read-only JSON
 * API, so the agent fetches the transcript itself.
 */
export function PromptMenu({
  sessionId,
  title,
  cwd,
  models,
  createdAt,
  parentSession,
}: PromptMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<SessionPromptVariant | null>(null);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // close on outside click / Escape; keyboard users get focus back on the trigger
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

  const copy = async (variant: SessionPromptVariant) => {
    const text = sessionPrompt(
      {
        origin: window.location.origin,
        sessionId,
        title,
        cwd,
        models,
        createdAt,
        ...(parentSession ? { parentSessionId: encodeSessionId(parentSession) } : {}),
      },
      variant,
    );
    try {
      await copyText(text);
      setCopied(variant);
      setFailed(false);
    } catch {
      setCopied(null);
      setFailed(true);
    }
    window.setTimeout(() => {
      setCopied((c) => (c === variant ? null : c));
      setFailed(false);
    }, 1800);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Copy a prompt that hands this session to another agent session"
        className={`rounded-lg border px-3 py-1 font-mono text-[11px] transition-colors ${
          failed
            ? "border-err/40 text-err"
            : open
              ? "border-ember-line/60 bg-ember/10 text-ember"
              : "border-hairline bg-panel text-faint hover:text-mute"
        }`}
      >
        {copied ? "copied ✓" : failed ? "copy failed" : "copy prompt ▾"}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-lg border border-hairline bg-raise p-1 shadow-xl"
        >
          <p className="px-2.5 pb-1 pt-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">
            paste into a new agent session
          </p>
          {VARIANTS.map((v) => (
            <button
              key={v.value}
              role="menuitem"
              onClick={() => copy(v.value)}
              className="flex w-full items-baseline gap-3 rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-ink/40"
            >
              <span className="shrink-0 font-mono text-[11px] text-inktext">
                {v.label}
                {copied === v.value && (
                  <span className="ml-1.5 text-ok">✓</span>
                )}
              </span>
              <span className="font-sans text-[11px] leading-snug text-faint">
                {v.desc}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
