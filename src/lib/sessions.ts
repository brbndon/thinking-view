import { readFileSync, realpathSync, statSync, watch, type FSWatcher } from "fs";
import { readdir } from "fs/promises";
import os from "os";
import path from "path";
import { computeTree } from "./tree.ts";
import { computeFailureSignatures, type FailureSignatures } from "./signatures.ts";

/**
 * Read-only parser for pi session files (JSONL under ~/.pi/agent/sessions).
 * Implements the documented session format (v3): JSONL entries forming a
 * tree via id/parentId. Never writes to session files.
 */

export const SESSION_DIR = path.resolve(
  process.env.PI_SESSIONS_DIR ||
    path.join(os.homedir(), ".pi", "agent", "sessions"),
);

// ---------- types ----------

export interface TextBlock {
  type: "text";
  text: string;
}
export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
}
export interface ToolCallBlock {
  type: "toolCall";
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}
export interface ImageBlock {
  type: "image";
  data: string;
  mimeType: string;
}
export type ContentBlock = TextBlock | ThinkingBlock | ToolCallBlock | ImageBlock;

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
}

export type EntryKind =
  | "message"
  | "model_change"
  | "thinking_level_change"
  | "compaction"
  | "branch_summary"
  | "session_info"
  | "custom"
  | "custom_message"
  | "label";

export type Role = "user" | "assistant" | "toolResult" | "bashExecution" | "custom";

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ParsedEntry {
  id: string;
  parentId: string | null;
  timestamp: string; // ISO
  kind: EntryKind;
  role?: Role;
  content?: ContentBlock[];
  /** joined text blocks (user prompts, tool output) */
  text?: string;
  /** joined thinking blocks for this message */
  thinking?: string;
  toolCalls?: ToolCall[];
  model?: string;
  provider?: string;
  usage?: Usage;
  stopReason?: string;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  command?: string;
  output?: string;
  exitCode?: number;
  truncated?: boolean;
  modelId?: string; // model_change
  thinkingLevel?: string; // thinking_level_change
  summary?: string; // compaction / branch_summary
  fromId?: string; // branch_summary — the branch root this summary closes
  tokensBefore?: number; // compaction
  name?: string; // session_info
  customType?: string; // custom / custom_message
  display?: boolean; // custom_message
  label?: string; // label
  targetId?: string; // label
  depth: number;
  onMain: boolean;
}

export interface ParsedSession {
  id: string; // session uuid
  relPath: string; // relative to SESSION_DIR
  filePath: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  name?: string;
  parentSession?: string;
  firstPrompt?: string;
  models: string[];
  providers: string[];
  messageCount: number;
  assistantCount: number;
  toolCallCount: number;
  thinkingBlocks: number;
  thinkingChars: number;
  responseChars: number;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  hasBranches: boolean;
  /** deterministic failure signals for cross-session pattern mining */
  signatures: FailureSignatures;
  fileSize: number;
  entries: ParsedEntry[];
}

// ---------- parsing ----------

const EMPTY: Record<string, unknown> = {};

function normalizeBlocks(content: unknown): ContentBlock[] {
  if (Array.isArray(content)) {
    // guard against non-object blocks (crafted files) — a throw here would
    // drop the whole entry
    return content.filter(
      (b): b is ContentBlock => typeof b === "object" && b !== null,
    ) as ContentBlock[];
  }
  if (typeof content === "string") return [{ type: "text", text: content }];
  return [];
}

function parseEntryLine(line: string): ParsedEntry | null {
  const raw = JSON.parse(line) as Record<string, unknown>;
  if (raw.type === "session") return null; // header line, not an entry
  if (!raw.id) return null; // entries without an id cannot form a tree or a DOM anchor
  const entry: ParsedEntry = {
    id: String(raw.id ?? ""),
    parentId: (raw.parentId as string | null) ?? null,
    timestamp: String(raw.timestamp ?? ""),
    kind: (raw.type as EntryKind) ?? "message",
    depth: 0,
    onMain: false,
  };
  switch (raw.type) {
    case "message": {
      const m = (raw.message ?? EMPTY) as Record<string, unknown>;
      const role = m.role as Role;
      entry.role = role;
      const blocks = normalizeBlocks(m.content);
      if (blocks.length) entry.content = blocks;
      if (role === "assistant") {
        entry.model = m.model as string;
        entry.provider = m.provider as string;
        entry.usage = m.usage as Usage;
        entry.stopReason = m.stopReason as string;
      }
      if (role === "toolResult") {
        entry.toolCallId = m.toolCallId as string;
        entry.toolName = m.toolName as string;
        entry.isError = m.isError as boolean;
        entry.usage = m.usage as Usage;
      }
      if (role === "bashExecution") {
        entry.command = m.command as string;
        entry.output = m.output as string;
        entry.exitCode = m.exitCode as number;
        entry.truncated = m.truncated as boolean;
      }
      const thinking = blocks
        .filter((b): b is ThinkingBlock => b.type === "thinking")
        .map((b) => b.thinking);
      if (thinking.length) entry.thinking = thinking.join("\n\n");
      const text = blocks
        .filter((b): b is TextBlock => b.type === "text")
        .map((b) => b.text);
      if (text.length) entry.text = text.join("\n\n");
      const calls = blocks
        .filter((b): b is ToolCallBlock => b.type === "toolCall")
        .map((b) => ({ id: b.id, name: b.name, arguments: b.arguments }));
      if (calls.length) entry.toolCalls = calls;
      break;
    }
    case "model_change":
      entry.modelId = raw.modelId as string;
      entry.provider = raw.provider as string;
      break;
    case "thinking_level_change":
      entry.thinkingLevel = raw.thinkingLevel as string;
      break;
    case "compaction":
      entry.summary = raw.summary as string;
      entry.tokensBefore = raw.tokensBefore as number;
      entry.usage = raw.usage as Usage | undefined;
      break;
    case "branch_summary":
      entry.summary = raw.summary as string;
      entry.fromId = raw.fromId as string | undefined;
      entry.usage = raw.usage as Usage | undefined;
      break;
    case "custom_message": {
      const blocks = normalizeBlocks(raw.content);
      if (blocks.length) entry.content = blocks;
      const text = blocks
        .filter((b): b is TextBlock => b.type === "text")
        .map((b) => b.text);
      if (text.length) entry.text = text.join("\n\n");
      entry.customType = typeof raw.customType === "string" ? raw.customType : undefined;
      entry.display = raw.display !== false;
      break;
    }
    case "label":
      entry.label = typeof raw.label === "string" ? raw.label : undefined;
      entry.targetId = typeof raw.targetId === "string" ? raw.targetId : undefined;
      break;
    case "session_info":
      entry.name = raw.name as string;
      break;
    default:
      break;
  }
  return entry;
}

/** Only complete lines (ending in \n) are parsed, so a file being written by
 *  a live pi session is safe to read. */
export function readEntriesFromText(text: string): ParsedEntry[] {
  const nl = text.lastIndexOf("\n");
  if (nl === -1) return [];
  const entries: ParsedEntry[] = [];
  for (const line of text.slice(0, nl).split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = parseEntryLine(line);
      if (parsed) entries.push(parsed);
    } catch {
      // skip malformed/partial lines
    }
  }
  return entries;
}

/** Read a session file. */
export function readEntries(filePath: string): ParsedEntry[] {
  return readEntriesFromText(readFileSync(filePath).toString("utf8"));
}

/** Aggregate entry-derived stats (counts, tokens, signatures). Used by the
 *  full parser and by `?until=` freezes so truncated views never leak
 *  full-session totals. */
export function computeEntryStats(entries: ParsedEntry[]): {
  models: string[];
  providers: string[];
  messageCount: number;
  assistantCount: number;
  toolCallCount: number;
  thinkingBlocks: number;
  thinkingChars: number;
  responseChars: number;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  firstPrompt?: string;
  name?: string;
  hasBranches: boolean;
  signatures: FailureSignatures;
  createdAt: string;
  updatedAt: string;
} {
  const models = new Set<string>();
  const providers = new Set<string>();
  let messageCount = 0;
  let assistantCount = 0;
  let toolCallCount = 0;
  let thinkingBlocks = 0;
  let thinkingChars = 0;
  let responseChars = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let cost = 0;
  let firstPrompt: string | undefined;
  let name: string | undefined;

  for (const e of entries) {
    if (e.kind === "message" && e.role) messageCount++;
    if (e.role === "assistant") {
      assistantCount++;
      if (e.model) models.add(e.model);
      if (e.provider) providers.add(e.provider);
      if (e.usage) {
        tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
        tokensOut += e.usage.output ?? 0;
        cost += e.usage.cost?.total ?? 0;
      }
      if (e.thinking) {
        thinkingBlocks++;
        thinkingChars += e.thinking.length;
      }
      if (e.text) responseChars += e.text.length;
    }
    if (e.role === "toolResult" && e.usage) {
      tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      tokensOut += e.usage.output ?? 0;
      cost += e.usage.cost?.total ?? 0;
    }
    // compactions and branch summaries are LLM-generated; pi counts their
    // usage in session totals (docs: "included in session token and cost totals")
    if ((e.kind === "compaction" || e.kind === "branch_summary") && e.usage) {
      tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      tokensOut += e.usage.output ?? 0;
      cost += e.usage.cost?.total ?? 0;
    }
    if (e.toolCalls?.length) toolCallCount += e.toolCalls.length;
    if (e.kind === "model_change" && e.modelId) models.add(e.modelId);
    if (e.role === "user" && e.text && firstPrompt === undefined) {
      firstPrompt = e.text.slice(0, 400);
    }
    if (e.kind === "session_info" && e.name) name = e.name;
  }

  const first = entries[0]?.timestamp ?? "";
  const last = entries.length ? entries[entries.length - 1].timestamp : first;

  return {
    models: [...models],
    providers: [...providers],
    messageCount,
    assistantCount,
    toolCallCount,
    thinkingBlocks,
    thinkingChars,
    responseChars,
    tokensIn,
    tokensOut,
    cost,
    firstPrompt,
    name,
    hasBranches: entries.some((x) => !x.onMain),
    signatures: computeFailureSignatures(entries),
    createdAt: first,
    updatedAt: last,
  };
}

/**
 * Freeze a session at an entry: truncate, recompute the main branch from the
 * cut, and recompute stats/signatures so agents never see future totals.
 * Clones entries so the cached session is never mutated. Returns null when
 * `untilId` is missing.
 */
export function freezeSessionAt(
  session: ParsedSession,
  untilId: string,
): ParsedSession | null {
  const idx = session.entries.findIndex((e) => e.id === untilId);
  if (idx === -1) return null;
  const entries = computeTree(
    session.entries.slice(0, idx + 1).map((e) => ({ ...e })),
  );
  const stats = computeEntryStats(entries);
  return {
    ...session,
    entries,
    models: stats.models,
    providers: stats.providers,
    messageCount: stats.messageCount,
    assistantCount: stats.assistantCount,
    toolCallCount: stats.toolCallCount,
    thinkingBlocks: stats.thinkingBlocks,
    thinkingChars: stats.thinkingChars,
    responseChars: stats.responseChars,
    tokensIn: stats.tokensIn,
    tokensOut: stats.tokensOut,
    cost: stats.cost,
    // keep the session's established name/firstPrompt when the freeze cuts
    // before session_info / the first user message — identity is stable
    firstPrompt: stats.firstPrompt ?? session.firstPrompt,
    name: stats.name ?? session.name,
    hasBranches: stats.hasBranches,
    signatures: stats.signatures,
    // createdAt stays the session start; updatedAt is the freeze point
    updatedAt: stats.updatedAt || session.updatedAt,
  };
}

function parseSession(relPath: string, filePath: string): ParsedSession {
  const rawText = readFileSync(filePath, "utf8");
  const entries = readEntriesFromText(rawText);

  const header: Record<string, unknown> = {};
  for (const line of rawText.split("\n")) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      if (obj.type === "session") {
        Object.assign(header, obj);
        break;
      }
    } catch {
      break;
    }
  }

  computeTree(entries);
  const stats = computeEntryStats(entries);
  const first =
    stats.createdAt || (typeof header.timestamp === "string" ? header.timestamp : "");

  return {
    id: String(header.id ?? path.basename(filePath, ".jsonl")),
    relPath,
    filePath,
    cwd: String(header.cwd ?? ""),
    createdAt: first,
    updatedAt: stats.updatedAt || first,
    name: stats.name,
    parentSession: header.parentSession as string | undefined,
    firstPrompt: stats.firstPrompt,
    models: stats.models,
    providers: stats.providers,
    messageCount: stats.messageCount,
    assistantCount: stats.assistantCount,
    toolCallCount: stats.toolCallCount,
    thinkingBlocks: stats.thinkingBlocks,
    thinkingChars: stats.thinkingChars,
    responseChars: stats.responseChars,
    tokensIn: stats.tokensIn,
    tokensOut: stats.tokensOut,
    cost: stats.cost,
    hasBranches: stats.hasBranches,
    signatures: stats.signatures,
    fileSize: 0, // set by loadSession from stat
    entries,
  };
}

// ---------- store (mtime-keyed cache) ----------

interface CacheEntry {
  mtimeMs: number;
  size: number;
  session: ParsedSession;
}

const cache = new Map<string, CacheEntry>();

function statOrNull(filePath: string) {
  try {
    return statSync(filePath);
  } catch {
    return null;
  }
}

function loadSession(relPath: string): ParsedSession | null {
  const filePath = path.join(SESSION_DIR, relPath);
  const st = statOrNull(filePath);
  if (!st || !st.isFile()) return null;
  const hit = cache.get(relPath);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
    return hit.session;
  }
  try {
    const session = parseSession(relPath, filePath);
    session.fileSize = st.size;
    cache.set(relPath, { mtimeMs: st.mtimeMs, size: st.size, session });
    return session;
  } catch {
    cache.delete(relPath);
    return null;
  }
}

async function walkJsonl(dir: string, out: string[] = []): Promise<string[]> {
  let items;
  try {
    items = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const it of items) {
    if (it.name.startsWith(".")) continue;
    const p = path.join(dir, it.name);
    if (it.isDirectory()) {
      await walkJsonl(p, out);
    } else if (it.isFile() && it.name.endsWith(".jsonl")) {
      out.push(p);
    }
  }
  return out;
}

export interface SessionSummary extends Omit<ParsedSession, "entries"> {
  isLive: boolean;
}

export async function listSessions(): Promise<SessionSummary[]> {
  const files = await walkJsonl(SESSION_DIR);
  const sessions: SessionSummary[] = [];
  for (const file of files) {
    const rel = path.relative(SESSION_DIR, file);
    const s = loadSession(rel);
    if (!s || (!s.entries.length && !s.createdAt)) continue;
    const now = Date.now();
    const lastTs = new Date(s.updatedAt).getTime();
    const { entries: _entries, ...rest } = s;
    void _entries; // strip the entry list from summaries
    sessions.push({
      ...rest,
      isLive: Number.isFinite(lastTs) && lastTs <= now && now - lastTs < 90_000,
    });
  }
  return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Lexical containment check for user-supplied rel paths (no `..` traversal,
 *  no absolute paths). Returns the joined path or null. */
export function resolveSessionPath(relPath: string): string | null {
  const joined = path.join(SESSION_DIR, relPath);
  if (path.resolve(SESSION_DIR, relPath) !== joined) return null;
  return joined;
}

let realSessionDir: string | null | undefined;

/** True when filePath is a real file inside the real session dir. Resolves
 *  symlinks, so links pointing outside the tree are rejected. */
function realpathInside(filePath: string): boolean {
  if (realSessionDir === undefined) {
    try {
      realSessionDir = realpathSync(/* turbopackIgnore: true */ SESSION_DIR);
    } catch {
      realSessionDir = null;
    }
  }
  if (realSessionDir === null) return false;
  let real: string;
  try {
    real = realpathSync(filePath);
  } catch {
    return false;
  }
  return real === realSessionDir || real.startsWith(realSessionDir + path.sep);
}

/** Resolve a rel path to an existing, contained session file, or null. */
export function resolveSessionFile(relPath: string): string | null {
  const filePath = resolveSessionPath(relPath);
  if (!filePath || !realpathInside(filePath)) return null;
  const st = statOrNull(filePath);
  return st && st.isFile() ? filePath : null;
}

export function getSession(relPath: string): ParsedSession | null {
  if (!resolveSessionFile(relPath)) return null;
  return loadSession(relPath);
}

// ---------- live watching (SSE backend) ----------

export interface LiveEvent {
  entries: ParsedEntry[];
  reset: boolean;
  mtimeMs: number;
  size: number;
}

/** Watch a session file for appends. Treats truncation and file replacement
 *  (rename/atomic rewrite, in-place rewrite) as authoritative resets, so the
 *  client replaces its state instead of appending stale data. Uses fs.watch
 *  with a size-polling fallback. */
export function createSessionWatcher(
  relPath: string,
  onEvent: (ev: LiveEvent) => void,
  onError: (err: unknown) => void,
): () => void {
  const filePath = path.join(SESSION_DIR, relPath);
  let offset = 0;
  let carry = "";
  let closed = false;
  let lastStat: { size: number; mtimeMs: number; ino: number } | undefined;
  let prevTail = "";
  let watcher: FSWatcher | undefined;

  const emit = (resetArg: boolean) => {
    if (closed) return;
    const st = statOrNull(filePath);
    if (!st || !st.isFile()) return;
    let reset = resetArg;
    if (lastStat && st.ino !== lastStat.ino) reset = true; // replaced (rename/atomic rewrite)
    if (!reset && lastStat && st.size === lastStat.size && st.mtimeMs === lastStat.mtimeMs) {
      return; // no new bytes, no rewrite — skip the read
    }
    try {
      const text = readFileSync(filePath, "utf8");
      if (text.length < offset) {
        // truncated — re-read from the top
        offset = 0;
        carry = "";
        reset = true;
      }
      if (!reset && lastStat && prevTail) {
        // appends must leave everything before the old offset untouched;
        // anything else means the file was rewritten in place
        if (text.slice(offset - prevTail.length, offset) !== prevTail) {
          offset = 0;
          carry = "";
          reset = true;
        }
      }
      if (reset) {
        // full re-read (connect or replacement) — never trust a stale offset
        offset = 0;
        carry = "";
      }
      const chunk = text.slice(offset);
      offset = text.length;
      prevTail = text.slice(Math.max(0, text.length - 4096));
      lastStat = { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino };
      const combined = carry + chunk;
      const lines = combined.split("\n");
      carry = lines.pop() ?? "";
      const entries: ParsedEntry[] = [];
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = parseEntryLine(line);
          if (parsed) entries.push(parsed);
        } catch {
          // partial line — wait for the rest
        }
      }
      if (reset) {
        // full re-read: include a final complete line that lacks \n
        if (carry.trim()) {
          try {
            const p = parseEntryLine(carry.trim());
            if (p) entries.push(p);
            carry = "";
          } catch {
            /* still growing */
          }
        }
      } else if (carry.trim()) {
        // tail flush: a complete JSON line written without a trailing newline
        try {
          const p = parseEntryLine(carry.trim());
          if (p) entries.push(p);
          carry = "";
        } catch {
          /* still growing */
        }
      }
      if (entries.length || reset) {
        onEvent({ entries, reset, mtimeMs: st.mtimeMs, size: st.size });
      }
    } catch (err) {
      onError(err);
    }
  };

  try {
    watcher = watch(filePath, () => emit(false));
  } catch {
    watcher = undefined;
  }
  const iv = setInterval(() => emit(false), 1500);

  emit(true); // initial snapshot

  return () => {
    closed = true;
    clearInterval(iv);
    watcher?.close();
  };
}
