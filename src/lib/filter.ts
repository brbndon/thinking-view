/**
 * Shared view logic for the timeline: entry filtering, thinking truncation,
 * and DOM anchors. Client-safe (no Node builtins) — used by the Timeline,
 * the reasoning outline, and the Markdown exporter so every surface shows
 * the same thing.
 */
import type { ParsedEntry } from "./sessions";

export interface ViewOptions {
  /** false = main branch only (the path that led to the final result) */
  all: boolean;
  /** true = keep only reasoning (assistant messages with thinking) plus model markers */
  thinkingOnly: boolean;
}

/** Long reasoning blocks are capped at this many characters by default. */
export const THINKING_TRUNCATE_CHARS = 6_000;

/** Per-entry predicate behind filterEntries — shared with the Markdown
 *  exporter so no surface can drift from the on-screen view filter. */
export function isEntryVisible(e: ParsedEntry, opts: ViewOptions): boolean {
  if (!opts.all && !e.onMain) return false;
  if (opts.thinkingOnly) {
    if (e.kind === "message") return e.role === "assistant" && !!e.thinking;
    return e.kind === "model_change" || e.kind === "thinking_level_change";
  }
  return true;
}

/** The filter the timeline applies; export and outline reuse it. */
export function filterEntries(
  entries: ParsedEntry[],
  opts: ViewOptions,
): ParsedEntry[] {
  return entries.filter((e) => isEntryVisible(e, opts));
}

/** Cut text at maxChars with a trailing ellipsis line. The cut backs off
 *  one code unit rather than split a UTF-16 surrogate pair (emoji). */
export function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let cut = maxChars;
  const hi = text.charCodeAt(cut - 1);
  const lo = text.charCodeAt(cut);
  if (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) cut -= 1;
  return text.slice(0, cut) + "\n…";
}

/** DOM anchor id for an entry wrapper (ids must be safe in getElementById). */
export function entryAnchorId(id: string): string {
  return `tv-entry-${String(id).replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/** Short human label for an entry — used by save-states and jump lists. */
export function entryShortLabel(e: ParsedEntry): string {
  const first = (s: string) => s.split("\n")[0].slice(0, 80);
  switch (e.kind) {
    case "message":
      if (e.role === "user") return `prompt · ${first(e.text ?? "") || "(empty)"}`;
      if (e.role === "assistant") return first(e.text ?? e.thinking ?? "") || "(assistant)";
      if (e.role === "bashExecution")
        return `bash ${first(e.command ?? "")}`.slice(0, 84);
      return `tool · ${e.toolName ?? "unknown"}`;
    case "compaction":
      return "context compacted";
    case "branch_summary":
      return "branch left behind";
    case "model_change":
      return `switched to ${e.modelId ?? "?"}`;
    case "thinking_level_change":
      return `thinking · ${e.thinkingLevel ?? "?"}`;
    case "label":
      return `label · ${e.label ?? ""}`;
    case "custom_message":
      return `custom · ${e.customType ?? "extension"}`;
    default:
      return e.kind;
  }
}
