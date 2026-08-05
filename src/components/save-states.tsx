"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ParsedEntry } from "@/lib/sessions";
import {
  addSaveState,
  pruneSaveStates,
  removeSaveState,
  saveStatesForSession,
  type SaveState,
  type SaveStateStorage,
} from "@/lib/bookmarks";
import { entryShortLabel } from "@/lib/filter";
import { saveStatePrompt, type SaveStateMode, type SessionPromptInput } from "@/lib/prompts";
import { fmtDate } from "@/lib/format";
import { copyText } from "@/lib/copy";
import { Hint } from "./ui";

function storage(): SaveStateStorage | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

/**
 * Save-states for one session: bookmarks live in localStorage (the app
 * never writes to session files). `ids` is the set of bookmarked entry ids
 * for the timeline markers.
 */
export function useSaveStates(sessionId: string) {
  const [states, setStates] = useState<SaveState[]>(() =>
    saveStatesForSession(storage(), sessionId),
  );
  const toggle = useCallback(
    (entryId: string) => {
      const s = storage();
      const has = saveStatesForSession(s, sessionId).some(
        (x) => x.entryId === entryId,
      );
      if (has) setStates(removeSaveState(s, sessionId, entryId));
      else setStates(addSaveState(s, { sessionId, entryId }));
    },
    [sessionId],
  );
  const remove = useCallback(
    (entryId: string) => {
      setStates(removeSaveState(storage(), sessionId, entryId));
    },
    [sessionId],
  );
  /** Drop bookmarks whose entry ids are no longer in this session. */
  const pruneToEntries = useCallback(
    (entryIds: Set<string>) => {
      const s = storage();
      const current = saveStatesForSession(s, sessionId);
      if (current.every((x) => entryIds.has(x.entryId))) return;
      setStates(
        pruneSaveStates(
          s,
          (x) => x.sessionId !== sessionId || entryIds.has(x.entryId),
          sessionId,
        ),
      );
    },
    [sessionId],
  );
  const ids = useMemo(() => new Set(states.map((s) => s.entryId)), [states]);
  return { states, ids, toggle, remove, pruneToEntries };
}

export interface SaveStatesPanelProps {
  /** prompt context for the resume/duel prompts (sessionId is the route id) */
  input: SessionPromptInput;
  entries: ParsedEntry[];
  states: SaveState[];
  onRemove: (entryId: string) => void;
  onJump: (entryId: string) => void;
}

/**
 * Collapsible list of saved moments in this session. Each save-state can
 * be jumped to, deleted, or handed to a new agent session: continue the
 * work from the frozen point, or duel the transcript (propose the move the
 * model should have made).
 */
export function SaveStatesPanel({
  input,
  entries,
  states,
  onRemove,
  onJump,
}: SaveStatesPanelProps) {
  const [open, setOpen] = useState(states.length > 0);
  const [copied, setCopied] = useState<SaveStateMode | null>(null);
  const [failed, setFailed] = useState(false);
  const prevLen = useRef(states.length);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  // opening the first bookmark (or any later add) expands the panel
  useEffect(() => {
    if (states.length > prevLen.current) setOpen(true);
    prevLen.current = states.length;
  }, [states.length]);

  const copy = async (mode: SaveStateMode, entryId: string) => {
    try {
      await copyText(saveStatePrompt({ ...input, entryId }, mode));
      setCopied(mode);
      setFailed(false);
    } catch {
      setCopied(null);
      setFailed(true);
    }
    window.setTimeout(() => {
      setCopied((c) => (c === mode ? null : c));
      setFailed(false);
    }, 1800);
  };

  return (
    <div className="mb-6 rounded-lg border border-hairline bg-panel/50">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left"
      >
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ember-dim">
          save-states
        </span>
        <span className="font-mono text-[10.5px] text-faint">
          {states.length} {states.length === 1 ? "moment" : "moments"} · this browser
        </span>
        <Hint
          focusable={false}
          text="Bookmarked moments in this session (stored in this browser, never in your session files). Each one can continue the work from that exact point — or duel the transcript: propose the move the assistant should have made, with the future hidden."
        />
        <span className="ml-auto font-mono text-[10.5px] text-faint">
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && (
        <div className="border-t border-hairline px-2 py-1.5">
          {failed && (
            <p className="px-2 pb-1 font-mono text-[10.5px] text-err">
              copy failed — clipboard unavailable
            </p>
          )}
          {states.length === 0 ? (
            <p className="px-2 py-1.5 font-sans text-[12.5px] leading-snug text-faint">
              Tap or click the <span className="text-ember">⚑</span> on any entry
              to save a moment — then resume or duel it from here.
            </p>
          ) : (
            <ul>
              {states.map((s) => {
                const e = byId.get(s.entryId);
                return (
                  <li
                    key={s.entryId}
                    className="flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-ink/40"
                  >
                    <span className="shrink-0 font-mono text-[10px] text-faint">
                      {fmtDate(s.createdAt)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-mute">
                      {e ? entryShortLabel(e) : `entry ${s.entryId}`}
                    </span>
                    <button
                      onClick={() => onJump(s.entryId)}
                      title="Scroll to this moment"
                      className="shrink-0 rounded border border-hairline bg-panel px-1.5 py-0.5 font-mono text-[10px] text-faint transition-colors hover:text-mute"
                    >
                      jump
                    </button>
                    <span className="flex shrink-0 gap-1">
                      <button
                        onClick={() => copy("next", s.entryId)}
                        title="Copy a prompt that duels the transcript from this frozen moment"
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                          copied === "next"
                            ? "border-ok/40 text-ok"
                            : "border-hairline bg-panel text-faint hover:text-mute"
                        }`}
                      >
                        {copied === "next" ? "copied ✓" : "what next?"}
                      </button>
                      <button
                        onClick={() => copy("continue", s.entryId)}
                        title="Copy a prompt that continues the work from this frozen moment"
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                          copied === "continue"
                            ? "border-ok/40 text-ok"
                            : "border-hairline bg-panel text-faint hover:text-mute"
                        }`}
                      >
                        {copied === "continue" ? "copied ✓" : "continue"}
                      </button>
                    </span>
                    <button
                      onClick={() => onRemove(s.entryId)}
                      title="Delete this save-state"
                      className="shrink-0 rounded border border-hairline bg-panel px-1.5 py-0.5 font-mono text-[10px] text-faint transition-colors hover:text-err"
                    >
                      ✕
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
