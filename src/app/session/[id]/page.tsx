"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ParsedEntry, ParsedSession } from "@/lib/sessions";
import { computeTree } from "@/lib/tree";
import { filterEntries, entryAnchorId } from "@/lib/filter";
import { fmtCost, fmtDate, fmtDuration, fmtTokens } from "@/lib/format";
import { encodeSessionId } from "@/lib/ids";
import type { SessionPromptInput } from "@/lib/prompts";
import { LiveDot, ModelBadge, Segmented, Stat, Wordmark, Hint } from "@/components/ui";
import { ScaleMenu } from "@/components/scale-menu";
import { Timeline } from "@/components/timeline";
import { PromptMenu } from "@/components/prompt-menu";
import { ExportMenu } from "@/components/export-menu";
import { ProcessBadge } from "@/components/process-badge";
import { HarvestButton } from "@/components/harvest-button";
import { HarvestPanel } from "@/components/harvest-panel";
import { ReasoningOutline } from "@/components/reasoning-outline";
import { DivergenceMap } from "@/components/divergence-map";
import { SaveStatesPanel, useSaveStates } from "@/components/save-states";

interface StreamMsg {
  entries?: ParsedEntry[];
  mtimeMs?: number;
}

// matches the server's isLive window in sessions.ts so the list page and
// the session page agree on what counts as a live session
const RECORDING_WINDOW = 90_000;

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [session, setSession] = useState<ParsedSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [thinkingOnly, setThinkingOnly] = useState(false);
  const [fullReasoning, setFullReasoning] = useState(false);
  const [connected, setConnected] = useState(false);
  const [recording, setRecording] = useState(false);
  const [liveIds, setLiveIds] = useState<Set<string>>(new Set());
  const bottomRef = useRef<HTMLDivElement>(null);
  const pendingJump = useRef<string | null>(null);
  const { states, ids, toggle, remove, pruneToEntries } = useSaveStates(id);
  const [harvestNonce, setHarvestNonce] = useState(0);

  const scrollToEntry = useCallback((entryId: string) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(entryAnchorId(entryId))?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  }, []);

  const jumpTo = useCallback(
    (entryId: string) => {
      // off-main entries are hidden in the default main-branch view — flip
      // to all entries so jump never silently no-ops
      const entry = session?.entries.find((e) => e.id === entryId);
      if (entry && !entry.onMain && !all) {
        pendingJump.current = entryId;
        setAll(true);
        return;
      }
      scrollToEntry(entryId);
    },
    [session, all, scrollToEntry],
  );

  // complete a jump that had to wait for the all-entries view to mount
  useEffect(() => {
    if (!all || !pendingJump.current) return;
    const entryId = pendingJump.current;
    pendingJump.current = null;
    // double-rAF: wait for React commit + layout
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToEntry(entryId)));
  }, [all, scrollToEntry]);

  // drop bookmarks whose entry ids disappeared (truncated/replaced sessions)
  useEffect(() => {
    if (!session) return;
    pruneToEntries(new Set(session.entries.map((e) => e.id)));
  }, [session, pruneToEntries]);

  // initial fetch
  useEffect(() => {
    let alive = true;
    fetch(`/api/sessions/${id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? "Session not found" : `HTTP ${res.status}`);
        const d = (await res.json()) as ParsedSession;
        if (alive) {
          setSession(d);
          setError(null);
        }
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [id]);

  // live stream (only when the initial fetch succeeded; close on error state)
  useEffect(() => {
    if (error) return;
    const es = new EventSource(`/api/sessions/${id}/stream`);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const flash = (entryIds: string[]) => {
      setLiveIds((prev) => {
        const next = new Set(prev);
        for (const eid of entryIds) next.add(eid);
        return next;
      });
      timers.push(
        setTimeout(() => {
          setLiveIds((prev) => {
            const next = new Set(prev);
            for (const eid of entryIds) next.delete(eid);
            return next;
          });
        }, 2000),
      );
    };
    const handle = (e: MessageEvent) => {
      const d = JSON.parse(e.data as string) as StreamMsg;
      if (d.mtimeMs !== undefined) {
        // clamp future timestamps (clock skew) — never "recording" for the future
        setRecording(
          d.mtimeMs <= Date.now() && Date.now() - d.mtimeMs < RECORDING_WINDOW,
        );
      }
      const isSnapshot = e.type === "snapshot";
      const delta = d.entries ?? [];
      // A snapshot is authoritative even when it is empty (the file was
      // truncated to nothing) — ignoring it would leave stale entries on
      // screen. Deltas with no entries carry nothing new.
      if (!isSnapshot && !delta.length) return;
      const lastId = delta.length ? delta[delta.length - 1].id : undefined;
      setSession((prev) => {
        if (!prev) return prev;
        if (!isSnapshot) {
          const sameTail =
            prev.entries.length > 0 &&
            lastId !== undefined &&
            prev.entries[prev.entries.length - 1].id === lastId;
          if (sameTail) return prev; // no-op
        }
        // snapshot is authoritative: replace. delta: append.
        // SSE entries carry no tree metadata — recompute depth/onMain so
        // the main-branch filter and indentation stay correct.
        const next = isSnapshot ? delta : [...prev.entries, ...delta];
        return { ...prev, entries: computeTree(next) };
      });
      if (!isSnapshot && delta.length) {
        const liveNow = !document.hidden;
        if (liveNow) flash(delta.map((en) => en.id));
      }
      if (delta.length) {
        requestAnimationFrame(() => {
          // the window is the scroller; measure it, not an overflow-free <main>
          const scroller = document.scrollingElement;
          if (!scroller) return;
          const nearBottom =
            scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 500;
          if (nearBottom) bottomRef.current?.scrollIntoView({ block: "end" });
          // the appended entries may commit after this frame — re-pin once
          requestAnimationFrame(() => {
            const s2 = document.scrollingElement;
            if (!s2) return;
            if (s2.scrollHeight - s2.scrollTop - s2.clientHeight < 500) {
              bottomRef.current?.scrollIntoView({ block: "end" });
            }
          });
        });
      }
    };
    es.addEventListener("snapshot", handle);
    es.addEventListener("delta", handle);
    es.addEventListener("ping", handle);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    return () => {
      es.close();
      for (const t of timers) clearTimeout(t);
    };
  }, [id, error]);

  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, []);

  if (error) {
    return (
      <main className="tv-shell mx-auto max-w-4xl px-5 py-24 text-center">
        <p className="font-serif text-[18px] italic text-mute">{error}</p>
        <p className="mt-4">
          <Link href="/" className="font-mono text-[12px] text-ember-dim hover:text-ember">
            ← back to sessions
          </Link>
        </p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="tv-shell mx-auto max-w-4xl px-5 py-24">
        <div className="animate-pulse space-y-3" aria-hidden>
          <div className="h-6 w-56 rounded bg-raise" />
          <div className="h-4 w-96 max-w-full rounded bg-raise/70" />
          <div className="h-24 rounded-lg bg-raise/50" />
          <div className="h-24 rounded-lg bg-raise/50" />
        </div>
      </main>
    );
  }

  const totalChars = session.thinkingChars + session.responseChars;
  const thoughtShare = totalChars ? Math.round((session.thinkingChars / totalChars) * 100) : 0;
  const forkedFrom = session.parentSession;
  const visible = filterEntries(session.entries, { all, thinkingOnly });
  const saveInput: SessionPromptInput = {
    origin: window.location.origin,
    sessionId: id,
    title: session.name ?? session.firstPrompt ?? "(untitled session)",
    cwd: session.cwd,
    models: session.models,
    createdAt: session.createdAt,
    ...(session.parentSession
      ? { parentSessionId: encodeSessionId(session.parentSession) }
      : {}),
  };

  return (
    <main className="tv-shell mx-auto max-w-4xl px-5 pb-24 sm:px-8">
      {/* top bar */}
      <header className="tv-chrome sticky top-0 z-10 -mx-5 mb-12 border-b px-5 py-4 sm:-mx-8 sm:px-8">
        <div className="mx-auto flex max-w-4xl items-center gap-4">
          <Link
            href="/"
            className="font-mono text-[12px] text-faint transition-colors hover:text-inktext"
          >
            ← sessions
          </Link>
          <Wordmark live={recording} />
          <Link
            href="/guide"
            className="font-mono text-[11px] text-faint transition-colors hover:text-inktext"
          >
            guide
          </Link>
          <ScaleMenu />
          <div className="ml-auto flex items-center gap-3">
            <span
              className={`flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] ${
                recording ? "text-ember-dim" : "text-faint"
              }`}
            >
              <LiveDot live={recording} />
              {recording ? (connected ? "recording" : "recording · disconnected") : "idle"}
            </span>
            {session.entries.length > 0 && (
              <button
                onClick={scrollToBottom}
                className="hidden rounded border border-hairline bg-panel px-2 py-0.5 font-mono text-[10.5px] text-mute transition-colors hover:text-inktext sm:block"
              >
                end ↓
              </button>
            )}
          </div>
        </div>
      </header>

      {/* identity */}
      <div className="mb-6">
        <p className="tv-eyebrow mb-4 font-mono text-[10px] text-ember-dim">session / trace</p>
        <h1 className="tv-display max-w-3xl text-[clamp(2rem,5vw,3.25rem)] font-semibold text-inktext">
          {session.name ?? session.firstPrompt ?? "(untitled session)"}
        </h1>
        {session.name && session.firstPrompt && (
          <p className="mt-1 line-clamp-2 font-sans text-[13.5px] text-mute">
            {session.firstPrompt}
          </p>
        )}
        <p className="mt-2 font-mono text-[11.5px] text-faint">{session.cwd}</p>
        {forkedFrom && (
          <p className="mt-0.5 font-mono text-[10.5px] text-faint">
            forked from {forkedFrom.split("/").pop()}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {session.models.map((m) => (
            <ModelBadge key={m} model={m} />
          ))}
          <ProcessBadge score={session.process} signatures={session.signatures} />
          <span className="font-mono text-[11px] text-faint">{fmtDate(session.createdAt)}</span>
          <span className="font-mono text-[11px] text-faint">·</span>
          <span className="font-mono text-[11px] text-faint">
            {fmtDuration(session.createdAt, session.updatedAt)}
          </span>
        </div>
      </div>

      {/* stats + controls */}
      <div className="tv-surface mb-10 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-4 sm:px-5">
        <Stat
          label="msgs"
          value={String(session.messageCount)}
          hint="Number of messages in the session — every prompt, answer, and tool result."
        />
        <Stat
          label="tokens"
          value={`${fmtTokens(session.tokensIn)}→${fmtTokens(session.tokensOut)}`}
          hint="The model's unit of reading and writing (roughly 4 characters). Left: tokens sent in — your prompts plus everything the model read back. Right: tokens the model generated."
        />
        <Stat
          label="cost"
          value={fmtCost(session.cost)}
          hint="Estimated cost of the model usage in this session."
        />
        <Stat
          label="reasoned"
          value={`${thoughtShare}%`}
          ember={thoughtShare > 0}
          hint="Share of the assistant's writing that was private reasoning rather than the visible answer."
        />
        <Stat
          label="tools"
          value={String(session.toolCallCount)}
          hint="How many times the assistant used a tool — reading or editing a file, running a command."
        />
        {session.hasBranches && (
          <Stat
            label="branches"
            value="yes"
            hint="The assistant explored an alternate path and left it behind. Switch to “all entries” to read it."
          />
        )}
        <div className="ml-auto flex items-center gap-2">
          <HarvestButton input={saveInput} onCopied={() => setHarvestNonce((n) => n + 1)} />
          <PromptMenu
            sessionId={id}
            title={session.name ?? session.firstPrompt ?? "(untitled session)"}
            cwd={session.cwd}
            models={session.models}
            createdAt={session.createdAt}
            parentSession={session.parentSession}
          />
          <ExportMenu session={session} all={all} />
          <span className="flex items-center gap-1.5">
            <Segmented
              options={[
                { value: "main", label: "main branch" },
                { value: "all", label: "all entries" },
              ]}
              value={all ? "all" : "main"}
              onChange={(v) => setAll(v === "all")}
            />
            <Hint
              text="Main branch: the path that led to the final result. All entries: every path explored, including abandoned ones (indented and tagged)."
              align="right"
            />
          </span>
          <span className="flex items-center gap-1.5">
            <button
              onClick={() => setThinkingOnly((v) => !v)}
              aria-pressed={thinkingOnly}
              className={`tv-control rounded-md border px-3 py-1.5 font-mono text-[10px] transition-colors ${
                thinkingOnly
                  ? "border-ember-line/70 bg-ember/15 text-ember"
                  : "border-hairline bg-panel text-faint hover:text-mute"
              }`}
            >
              {thinkingOnly ? "thinking only ◉" : "thinking only"}
            </button>
            <Hint
              text="Hide answers and tools — read just the reasoning, like a trace of the assistant's thinking."
              align="right"
            />
          </span>
          <span className="flex items-center gap-1.5">
            <button
              onClick={() => setFullReasoning((v) => !v)}
              aria-pressed={fullReasoning}
              className={`tv-control rounded-md border px-3 py-1.5 font-mono text-[10px] transition-colors ${
                fullReasoning
                  ? "border-ember-line/70 bg-ember/15 text-ember"
                  : "border-hairline bg-panel text-faint hover:text-mute"
              }`}
            >
              {fullReasoning ? "full reasoning ◉" : "full reasoning"}
            </button>
            <Hint
              text="Off (default): very long reasoning blocks are cut at 6,000 characters with a “show full” button. On: render every block in full."
              align="right"
            />
          </span>
        </div>
      </div>

      <HarvestPanel key={id} sessionId={id} input={saveInput} waitNonce={harvestNonce} />

      {/* reasoning outline */}
      <ReasoningOutline entries={visible} />

      {/* abandoned paths and saved moments */}
      <DivergenceMap entries={session.entries} onJump={jumpTo} />
      <SaveStatesPanel
        input={saveInput}
        entries={session.entries}
        states={states}
        onRemove={remove}
        onJump={jumpTo}
      />

      {/* timeline */}
      <Timeline
        entries={session.entries}
        all={all}
        thinkingOnly={thinkingOnly}
        liveIds={liveIds}
        fullReasoning={fullReasoning}
        bookmarked={ids}
        onToggleBookmark={toggle}
      />
      <div ref={bottomRef} className="h-1" />

      <footer className="mt-20 text-center font-mono text-[10px] text-faint">
        {session.filePath}
      </footer>
    </main>
  );
}
