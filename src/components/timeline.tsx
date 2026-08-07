"use client";

import { useState } from "react";
import type { ParsedEntry } from "@/lib/sessions";
import { entryAnchorId, filterEntries } from "@/lib/filter";
import { fmtCost, fmtTokens } from "@/lib/format";
import { ModelBadge, Hint } from "./ui";
import { ThinkingBlock } from "./thinking-block";

export interface TimelineProps {
  entries: ParsedEntry[];
  all: boolean;
  thinkingOnly: boolean;
  liveIds?: Set<string>;
  /** true = render every reasoning block uncapped */
  fullReasoning?: boolean;
  /** entry ids with a save-state marker */
  bookmarked?: Set<string>;
  /** when set, entries show a hover bookmark button */
  onToggleBookmark?: (entryId: string) => void;
}

export function Timeline({
  entries,
  all,
  thinkingOnly,
  liveIds,
  fullReasoning = false,
  bookmarked,
  onToggleBookmark,
}: TimelineProps) {
  const visible = filterEntries(entries, { all, thinkingOnly });

  if (!visible.length) {
    return (
      <div className="rounded-lg border border-dashed border-hairline py-14 text-center">
        <p className="font-serif text-[15px] italic text-mute">
          {thinkingOnly
            ? "No reasoning recorded in this view."
            : "This session has no entries yet."}
        </p>
        {thinkingOnly && (
          <p className="mt-1 font-mono text-[11px] text-faint">
            models without thinking blocks leave no trace
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {visible.map((e) => (
        // scroll-mt-16: keep outline jumps clear of the sticky top bar
        <div
          key={e.id}
          id={entryAnchorId(e.id)}
          style={!e.onMain ? { marginLeft: Math.min(e.depth, 6) * 16 } : undefined}
          className={`group relative scroll-mt-16 ${liveIds?.has(e.id) ? "animate-flash rounded-lg" : ""}`}
        >
          {onToggleBookmark && bookmarkable(e) && (
            <button
              onClick={() => onToggleBookmark(e.id)}
              aria-pressed={bookmarked?.has(e.id) ?? false}
              aria-label={
                bookmarked?.has(e.id)
                  ? "Remove this save-state"
                  : "Save this moment as a save-state"
              }
              title={
                bookmarked?.has(e.id)
                  ? "Remove this save-state"
                  : "Save this moment as a save-state"
              }
              className={`absolute -left-3 top-0.5 z-10 rounded px-0.5 font-mono text-[11px] transition-opacity focus-visible:opacity-100 focus-visible:text-mute focus-visible:outline focus-visible:outline-1 focus-visible:outline-ember-line/60 ${
                bookmarked?.has(e.id)
                  ? "text-ember opacity-100"
                  : // always visible on touch / coarse pointers; hover-reveal only when hover exists
                    "text-faint opacity-100 hover:text-mute [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
              }`}
            >
              ⚑
            </button>
          )}
          <EntryView e={e} thinkingOnly={thinkingOnly} live={!!liveIds?.has(e.id)} fullReasoning={fullReasoning} />
          {!e.onMain && (
            <div className="mt-1 flex items-center gap-1.5 pl-1 font-mono text-[10px] text-faint">
              <span className="h-px w-3 bg-faint/50" />
              abandoned branch
              <Hint
                text="An alternate path the assistant explored and left behind — not part of the final result."
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** entries worth bookmarking: anything with substance, not the tiny markers */
function bookmarkable(e: ParsedEntry): boolean {
  return e.kind === "message" || e.kind === "compaction" || e.kind === "branch_summary";
}

function EntryView({
  e,
  thinkingOnly,
  live,
  fullReasoning,
}: {
  e: ParsedEntry;
  thinkingOnly: boolean;
  live: boolean;
  fullReasoning: boolean;
}) {
  switch (e.kind) {
    case "message":
      if (e.role === "user") return <UserEntry e={e} />;
      if (e.role === "assistant")
        return (
          <AssistantEntry
            e={e}
            thinkingOnly={thinkingOnly}
            live={live}
            fullReasoning={fullReasoning}
          />
        );
      if (e.role === "toolResult" || e.role === "bashExecution")
        return <ToolResultEntry e={e} />;
      return null;
    case "model_change":
      return (
        <div className="flex items-center gap-3 py-1">
          <div className="h-px flex-1 bg-hairline" />
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
            switched to
          </span>
          <ModelBadge model={e.modelId ?? "?"} provider={e.provider} />
          <Hint
            text="Mid-session, pi changed which AI model was answering."
          />
          <div className="h-px flex-1 bg-hairline" />
        </div>
      );
    case "thinking_level_change":
      return (
        <div className="flex items-center justify-center gap-1.5 py-1 font-mono text-[10px] text-faint">
          <span>thinking · {e.thinkingLevel}</span>
          <Hint text="How deeply the model was asked to think — pi adjusts this as a session goes on." />
        </div>
      );
    case "compaction":
      return <CollapsibleMarker label="context compacted" note={e.tokensBefore ? `${fmtTokens(e.tokensBefore)} tokens folded into a summary` : undefined} body={e.summary} hint="The conversation got long, so older context was summarized to make room." />;
    case "branch_summary":
      return <CollapsibleMarker label="branch left behind" body={e.summary} hint="An abandoned branch, summarized — what was tried and why it was dropped." />;
    case "custom_message":
      return e.display === false ? null : <CustomMessageEntry e={e} />;
    case "label":
      return e.label ? (
        <div className="flex items-center gap-1.5 py-1 font-mono text-[10px] text-ember-dim">
          <span aria-hidden>⚑</span>
          <span className="uppercase tracking-[0.14em]">label</span>
          <span>{e.label}</span>
          <Hint text="A milestone pi recorded in the session." />
        </div>
      ) : null;
    default:
      return null;
  }
}

function UserEntry({ e }: { e: ParsedEntry }) {
  return (
    <div className="rounded-lg border border-hairline bg-panel/60 px-4 py-3">
      <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
        <span>Prompt</span>
        <Hint text="What you typed — your request to the assistant." />
      </div>
      <div className="font-sans text-[15px] leading-relaxed whitespace-pre-wrap break-words text-inktext">
        {e.text || "…"}
      </div>
    </div>
  );
}

function CustomMessageEntry({ e }: { e: ParsedEntry }) {
  return (
    <div className="rounded-lg border border-hairline bg-panel/60 px-4 py-3">
      <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
        custom · {e.customType ?? "extension"}
      </div>
      <div className="font-sans text-[14px] leading-relaxed whitespace-pre-wrap break-words text-mute">
        {e.text || "…"}
      </div>
    </div>
  );
}

function AssistantEntry({
  e,
  thinkingOnly,
  live,
  fullReasoning,
}: {
  e: ParsedEntry;
  thinkingOnly: boolean;
  live: boolean;
  fullReasoning: boolean;
}) {
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <ModelBadge model={e.model ?? "unknown"} provider={e.provider} />
        {e.stopReason && e.stopReason !== "stop" && (
          <span className="font-mono text-[10px] text-err">{e.stopReason}</span>
        )}
        {e.usage && (
          <span className="ml-auto font-mono text-[10.5px] text-faint">
            {fmtTokens(e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0))}
            {" → "}
            {fmtTokens(e.usage.output ?? 0)} tok · {fmtCost(e.usage.cost?.total ?? 0)}
          </span>
        )}
      </div>
      {e.thinking && (
        <ThinkingBlock
          key={`${e.id}:${thinkingOnly ? "t" : "a"}`}
          thinking={e.thinking}
          defaultOpen={thinkingOnly}
          live={live}
          full={fullReasoning}
        />
      )}
      {e.text && (
        <div
          className={`mt-2 font-sans leading-relaxed whitespace-pre-wrap break-words ${
            thinkingOnly
              ? "text-[13px] text-mute"
              : "text-[15px] text-inktext"
          }`}
        >
          {e.text}
        </div>
      )}
      {e.toolCalls && e.toolCalls.length > 0 && !thinkingOnly && (
        <ToolCalls calls={e.toolCalls} />
      )}
    </div>
  );
}

function ToolCalls({
  calls,
}: {
  calls: { id: string; name: string; arguments: Record<string, unknown> }[];
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {calls.map((c, i) => (
        <div key={c.id} className="rounded-md border border-toolline bg-toolbg">
          <button
            onClick={() => setOpen(open === i ? null : i)}
            aria-expanded={open === i}
            className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
          >
            <span className="font-mono text-[11.5px] text-tool">{c.name}</span>
            <span className="font-mono text-[10.5px] text-faint">{c.id.slice(0, 8)}</span>
            <span className="ml-auto font-mono text-[10.5px] text-faint">
              {open === i ? "▾" : "▸"}
            </span>
          </button>
          {open === i && (
            <pre className="max-h-64 overflow-auto border-t border-toolline/60 px-2.5 py-2 font-mono text-[11px] whitespace-pre-wrap break-words text-tool/90">
              {JSON.stringify(c.arguments, null, 2)}
            </pre>
          )}
        </div>
      ))}
    </div>
  );
}

function ToolResultEntry({ e }: { e: ParsedEntry }) {
  const [open, setOpen] = useState(false);
  const isBash = e.role === "bashExecution";
  const label = isBash
    ? `bash ${e.command ?? ""}`
    : e.toolName === "bash"
      ? "bash"
      : `tool · ${e.toolName ?? "unknown"}`;
  const output = isBash ? e.output : e.text;
  const ok =
    e.isError !== true && (e.exitCode === undefined || e.exitCode === 0);
  return (
    <div className="rounded-md border border-hairline bg-ink/50">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left"
      >
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-mute">
          {label}
        </span>
        <span className="shrink-0">
          <Hint
            focusable={false}
            text="An action the assistant took on your computer — click to see what it did and the result."
          />
        </span>
        <span
          className={`whitespace-nowrap font-mono text-[10.5px] ${ok ? "text-ok" : "text-err"}`}
        >
          {e.exitCode !== undefined ? `exit ${e.exitCode}` : e.isError ? "error" : "ok"}
        </span>
        <span className="font-mono text-[10.5px] text-faint">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="border-t border-hairline px-2.5 py-2">
          <pre className="max-h-[28rem] overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words text-tool">
            {output || "(no output)"}
          </pre>
          {e.truncated && (
            <div className="mt-1 font-mono text-[10px] text-faint">
              output truncated by pi
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CollapsibleMarker({
  label,
  note,
  body,
  hint,
}: {
  label: string;
  note?: string;
  body?: string;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-hairline bg-panel/50 px-3 py-2">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left"
      >
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
          {label}
        </span>
        {hint && <Hint focusable={false} text={hint} />}
        {note && <span className="font-mono text-[10px] text-faint">{note}</span>}
        {body && (
          <span className="ml-auto font-mono text-[10px] text-faint">
            {open ? "▾" : "▸"}
          </span>
        )}
      </button>
      {open && body && (
        <div className="mt-2 font-sans text-[13px] leading-relaxed text-mute">
          {body}
        </div>
      )}
    </div>
  );
}
