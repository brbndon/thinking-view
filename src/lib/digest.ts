/**
 * Deterministic distillation digest: the session's main branch grouped into
 * turns, each pairing the user prompt with the assistant's thinking, answer,
 * tool calls and their outcomes — plus per-turn flags, the failure
 * signatures, and the divergence map. This is the feed for "distillation"
 * prompts: a third-party agent fetches the digest instead of the raw
 * (potentially megabyte) transcript, so every thought sits next to its
 * outcome with entry ids to cite.
 *
 * Pure and client-safe (no Node builtins): shared by the API route and the
 * test suite, and derived from the same parser as stats/signatures so no
 * surface can drift.
 *
 * Semantics (read before mining):
 * - Main branch only. Abandoned branches are summarized in `divergences`,
 *   never inline; the fork's turn is recorded on each divergence.
 * - A turn starts at each user message on the main branch. Sessions with no
 *   user prompt at all (agent-only / subagent runs) produce one turn with no
 *   prompt.
 * - Tool call outcomes: a bash tool call resolves through its bashExecution
 *   twin when one exists (authoritative, same pairing rule as signatures);
 *   otherwise through its toolResult by toolCallId. A bashExecution with no
 *   tool call (interactive !/!! runs) becomes a call with `interactive`.
 *   `ok` for bash is exitCode === 0 (undefined = killed/cancelled).
 * - `redo` counts identical tool+args re-invocations *within the turn*
 *   (0 = first occurrence); the session-level signatures section carries the
 *   global redo/recovery picture.
 * - Turn tokens/cost cover the conversation (assistant + toolResult usage);
 *   compaction and branch_summary usage stays in the session-level stats.
 * - Long fields are capped; every capped field is flagged so an agent knows
 *   to fetch the raw transcript for the full text. maxThinkingChars=0 means
 *   unlimited.
 */
import type { ParsedEntry, ParsedSession, ToolCall, Usage } from "./sessions.ts";
import { truncateText } from "./filter.ts";
import { computeDivergences } from "./divergence.ts";
import { pathFromArgs, stableStringify, type FailureSignatures } from "./signatures.ts";

export type DigestMode = "digest" | "thinking" | "signals";

export interface DigestOptions {
  mode?: DigestMode;
  /** per-assistant-message cap for thinking text; 0 = unlimited. Default 50_000. */
  maxThinkingChars?: number;
  /** per-assistant-message cap for answer text; 0 = unlimited. Default 30_000. */
  maxAnswerChars?: number;
  /** per-user-message cap for prompt text; 0 = unlimited. Default 20_000. */
  maxPromptChars?: number;
  /** per-tool-call cap for serialized arguments. Default 1_000. */
  maxArgsChars?: number;
  /** per-result cap for the output excerpt. Default 1_200. */
  maxExcerptChars?: number;
}

export const DEFAULT_MAX_THINKING_CHARS = 50_000;
export const DEFAULT_MAX_ANSWER_CHARS = 30_000;
export const DEFAULT_MAX_PROMPT_CHARS = 20_000;
export const DEFAULT_MAX_ARGS_CHARS = 1_000;
export const DEFAULT_MAX_EXCERPT_CHARS = 1_200;

export interface DigestToolResult {
  /** entry id of the toolResult / bashExecution that carries the outcome */
  entryId: string;
  ok: boolean;
  /** exitCode for bashExecution outcomes; undefined for toolResult outcomes */
  exitCode?: number;
  excerpt: string;
  excerptTruncated: boolean;
}

export interface DigestToolCall {
  name: string;
  /** tool call id; "" for interactive bash runs that have no model call */
  id: string;
  /** entry id of the entry that carries the call (assistant or bashExecution) */
  entryId: string;
  args?: string;
  argsTruncated: boolean;
  result?: DigestToolResult;
  /** true for bash runs with no model tool call (interactive !/!! ) */
  interactive?: boolean;
  /** nth identical tool+args invocation within the turn: 0 = first */
  redo: number;
  /** an earlier occurrence of this call in the same turn failed */
  redoHadFailure: boolean;
}

export interface DigestAssistantMessage {
  entryId: string;
  model?: string;
  provider?: string;
  stopReason?: string;
  thinking?: string;
  thinkingTruncated: boolean;
  thinkingChars: number;
  answer?: string;
  answerTruncated: boolean;
  answerChars: number;
}

export interface DigestEvent {
  kind:
    | "model_change"
    | "thinking_level_change"
    | "compaction"
    | "branch_summary"
    | "note";
  entryId: string;
  detail: string;
}

export interface TurnFlags {
  /** any failed tool call, failed bash run, or assistant stopReason error in the turn */
  hadError: boolean;
  /** at least one assistant message in the turn had non-empty answer text */
  hadAnswer: boolean;
  /**
   * the last assistant message closed cleanly with non-empty answer text:
   * stop / end_turn (or missing stopReason only when that message opened no
   * tools) — not mid tool-use, not error, not truncated stop reasons
   */
  closedWithAnswer: boolean;
  /** outcome of the first tool call with a result; null when the turn had none */
  firstTrySuccess: boolean | null;
  /** tool calls whose name or command is a build/test/check/lint/typecheck move */
  verificationMoves: number;
  /** distinct file paths touched by file-touching tool calls */
  editedFiles: number;
  /** edited at least one file and ran at least one verification move */
  editedThenVerified: boolean;
  /** repeated identical tool+args invocations within the turn (2nd+ occurrences) */
  redos: number;
  /** redo loops in the turn that had ≥1 failure and ended in success */
  recoveries: number;
  toolCalls: number;
  failedCalls: number;
}

/** Normalize stopReason for comparisons (case, hyphen, underscore). */
function normalizeStopReason(reason?: string): string {
  return (reason ?? "").toLowerCase().replace(/[-_]/g, "");
}

/** stopReason values that mean the assistant finished speaking (not tool-use / error). */
function isCleanAnswerStop(reason?: string): boolean {
  if (!reason) return false;
  const r = normalizeStopReason(reason);
  return r === "stop" || r === "endturn" || r === "end";
}

function isToolUseStop(reason?: string): boolean {
  if (!reason) return false;
  return /tool[_-]?use/i.test(reason);
}

function isErrorStop(reason?: string): boolean {
  return normalizeStopReason(reason) === "error";
}

export interface DigestTurn {
  /** 1-based turn number, in main-branch order */
  turn: number;
  /** full user prompt text; undefined when the turn had no user prompt */
  prompt?: string;
  promptEntryId?: string;
  promptTruncated: boolean;
  assistantMessages: DigestAssistantMessage[];
  toolCalls: DigestToolCall[];
  events: DigestEvent[];
  flags: TurnFlags;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  startedAt?: string;
  endedAt?: string;
  /** milliseconds between the turn's first and last entry, when parseable */
  durationMs?: number;
}

export interface DigestDivergence {
  rootId: string;
  forkId: string;
  entries: number;
  chars: number;
  hasSummary: boolean;
  firstThinking?: string;
  toolNames: string[];
  /** 1-based turn the fork happened in; 0 when it forks before the first turn */
  turn: number;
}

export interface SessionDigest {
  kind: "digest";
  mode: DigestMode;
  session: {
    id: string;
    name?: string;
    cwd: string;
    createdAt: string;
    updatedAt: string;
    parentSession?: string;
  };
  /** session totals as the raw endpoint reports them — they include
   *  abandoned branches; the turns below cover the main branch only */
  stats: {
    messageCount: number;
    assistantCount: number;
    toolCallCount: number;
    thinkingBlocks: number;
    thinkingChars: number;
    responseChars: number;
    tokensIn: number;
    tokensOut: number;
    cost: number;
    models: string[];
    providers: string[];
    hasBranches: boolean;
  };
  signatures: FailureSignatures;
  divergences: DigestDivergence[];
  turns: DigestTurn[];
  meta: {
    entryCount: number;
    turns: number;
    thinkingChars: number;
    answerChars: number;
    truncatedThinking: number;
    truncatedAnswers: number;
    maxThinkingChars: number;
    mode: DigestMode;
    note: string;
  };
}

/** Tool names or commands that read as a verification move (build/test/lint). */
function isVerificationCall(name: string, command?: string): boolean {
  if (/\b(?:test|tests?|check|typecheck|lint|build|verify|spec|ci)\b/i.test(name)) {
    return true;
  }
  if (!command) return false;
  return (
    /\b(?:npm|pnpm|yarn|npx|bun|uv|pip|pipx|make|cargo|go|swift|gradle|mvn|deno)\b[\s\S]{0,60}\b(?:test|tests?|check|typecheck|lint|build|verify|ci)\b/i.test(
      command,
    )
  );
}

function eventDetail(e: ParsedEntry): string {
  switch (e.kind) {
    case "model_change":
      return `model · ${e.modelId ?? "unknown"}`;
    case "thinking_level_change":
      return `thinking · ${e.thinkingLevel ?? "unknown"}`;
    case "compaction":
      return (
        `compacted ${e.tokensBefore ?? "?"} tokens` +
        (e.summary ? ` — ${truncateText(e.summary, 400)}` : "")
      );
    case "branch_summary":
      return e.summary ? truncateText(e.summary, 400) : "branch left behind";
    default:
      return truncateText(e.text ?? "", 400);
  }
}

interface TurnBuilder {
  turn: number;
  prompt?: string;
  promptEntryId?: string;
  promptTruncated: boolean;
  assistants: DigestAssistantMessage[];
  pendingCalls: { call: ToolCall; entryId: string }[];
  /** bash command → authoritative bashExecution entry */
  bashExecs: Map<string, { entryId: string; exitCode?: number; output?: string }>;
  /** toolCallId → toolResult entry */
  results: Map<string, { entryId: string; ok: boolean; text?: string; toolName?: string }>;
  events: DigestEvent[];
  tokensIn: number;
  tokensOut: number;
  cost: number;
  startedAt?: string;
  endedAt?: string;
  redoKeys: Map<string, { count: number; sawFailure: boolean; lastOk?: boolean }>;
  flags: TurnFlags;
}

function newTurn(turn: number): TurnBuilder {
  return {
    turn,
    promptTruncated: false,
    assistants: [],
    pendingCalls: [],
    bashExecs: new Map(),
    results: new Map(),
    events: [],
    tokensIn: 0,
    tokensOut: 0,
    cost: 0,
    redoKeys: new Map(),
    flags: {
      hadError: false,
      hadAnswer: false,
      closedWithAnswer: false,
      firstTrySuccess: null,
      verificationMoves: 0,
      editedFiles: 0,
      editedThenVerified: false,
      redos: 0,
      recoveries: 0,
      toolCalls: 0,
      failedCalls: 0,
    },
  };
}

function addUsage(t: TurnBuilder, usage?: Usage): void {
  if (!usage) return;
  t.tokensIn += usage.input + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
  t.tokensOut += usage.output ?? 0;
  t.cost += usage.cost?.total ?? 0;
}

function cap(text: string, maxChars: number, truncatedFlag: (v: boolean) => void): string {
  if (maxChars === 0 || text.length <= maxChars) return text;
  truncatedFlag(true);
  return truncateText(text, maxChars);
}

export function computeSessionDigest(
  session: ParsedSession,
  opts: DigestOptions = {},
): SessionDigest {
  const mode = opts.mode ?? "digest";
  const maxThinking = opts.maxThinkingChars ?? DEFAULT_MAX_THINKING_CHARS;
  const maxAnswer = opts.maxAnswerChars ?? DEFAULT_MAX_ANSWER_CHARS;
  const maxPrompt = opts.maxPromptChars ?? DEFAULT_MAX_PROMPT_CHARS;
  const maxArgs = opts.maxArgsChars ?? DEFAULT_MAX_ARGS_CHARS;
  const maxExcerpt = opts.maxExcerptChars ?? DEFAULT_MAX_EXCERPT_CHARS;

  const main = session.entries.filter((e) => e.onMain);
  const turns: TurnBuilder[] = [];
  let cur: TurnBuilder | null = null;
  const idToTurn = new Map<string, number>();

  const touch = (e: ParsedEntry) => {
    if (!cur) {
      cur = newTurn(1);
      turns.push(cur);
    }
    if (cur.startedAt === undefined) cur.startedAt = e.timestamp;
    cur.endedAt = e.timestamp;
    idToTurn.set(e.id, turns.length - 1);
  };

  for (const e of main) {
    if (e.kind === "message" && e.role === "user") {
      const t = newTurn(turns.length + 1);
      cur = t;
      turns.push(t);
      idToTurn.set(e.id, turns.length - 1);
      if (e.text) {
        t.prompt = cap(e.text, maxPrompt, (v) => (t.promptTruncated = v));
        t.promptEntryId = e.id;
      }
      t.startedAt = e.timestamp;
      continue;
    }

    if (!cur) {
      // entries before any user prompt (agent-only / subagent run)
      cur = newTurn(1);
      turns.push(cur);
    }
    touch(e);

    if (e.kind === "message") {
      if (e.role === "assistant") {
        const msg: DigestAssistantMessage = {
          entryId: e.id,
          model: e.model,
          provider: e.provider,
          stopReason: e.stopReason,
          thinkingTruncated: false,
          thinkingChars: e.thinking?.length ?? 0,
          answerTruncated: false,
          answerChars: e.text?.length ?? 0,
        };
        if (e.thinking) {
          msg.thinking = cap(e.thinking, maxThinking, (v) => (msg.thinkingTruncated = v));
        }
        if (e.text) {
          msg.answer = cap(e.text, maxAnswer, (v) => (msg.answerTruncated = v));
        }
        cur.assistants.push(msg);
        addUsage(cur, e.usage);
        if (isErrorStop(e.stopReason)) cur.flags.hadError = true;
        for (const c of e.toolCalls ?? []) cur.pendingCalls.push({ call: c, entryId: e.id });
      } else if (e.role === "toolResult") {
        addUsage(cur, e.usage);
        if (e.toolCallId && e.text) {
          cur.results.set(e.toolCallId, {
            entryId: e.id,
            ok: e.isError !== true,
            text: e.text,
            toolName: e.toolName,
          });
        }
      } else if (e.role === "bashExecution") {
        if (e.command) {
          cur.bashExecs.set(e.command, {
            entryId: e.id,
            exitCode: e.exitCode,
            output: e.output,
          });
        }
      }
    } else if (
      e.kind === "model_change" ||
      e.kind === "thinking_level_change" ||
      e.kind === "compaction" ||
      e.kind === "branch_summary"
    ) {
      cur.events.push({ kind: e.kind, entryId: e.id, detail: eventDetail(e) });
    } else if (e.kind === "custom_message" && e.display !== false) {
      cur.events.push({ kind: "note", entryId: e.id, detail: eventDetail(e) });
    }
  }

  // finalize: resolve tool calls, redo flags, per-turn flags
  const finalized: DigestTurn[] = turns.map((t) => {
    const calls: DigestToolCall[] = [];
    const consumedResults = new Set<string>();
    const consumedBash = new Set<string>();
    let firstResult: boolean | null = null;

    for (const { call, entryId } of t.pendingCalls) {
      const args = call.arguments ?? {};
      const isBash = call.name === "bash" && typeof args.command === "string";
      const bashTwin = isBash ? t.bashExecs.get(args.command as string) : undefined;
      if (bashTwin) consumedBash.add(args.command as string);

      const key = call.name + "\n" + stableStringify(args);
      const prior = t.redoKeys.get(key);
      const redo = prior ? prior.count : 0;
      const redoHadFailure = prior ? prior.sawFailure : false;
      const ok = bashTwin
        ? bashTwin.exitCode === 0
        : t.results.has(call.id)
          ? t.results.get(call.id)!.ok
          : undefined;

      if (bashTwin) consumedResults.add(call.id);
      else if (t.results.has(call.id)) consumedResults.add(call.id);

      const argsText = stableStringify(args);
      const callRec: DigestToolCall = {
        name: call.name,
        id: call.id,
        entryId,
        args: mode === "digest" ? argsText : undefined,
        argsTruncated: mode === "digest" && argsText.length > maxArgs,
        redo,
        redoHadFailure,
      };
      if (bashTwin || t.results.has(call.id)) {
        const rec: DigestToolResult = bashTwin
          ? {
              entryId: bashTwin.entryId,
              ok: bashTwin.exitCode === 0,
              exitCode: bashTwin.exitCode,
              excerpt: "",
              excerptTruncated: false,
            }
          : {
              entryId: t.results.get(call.id)!.entryId,
              ok: t.results.get(call.id)!.ok,
              excerpt: "",
              excerptTruncated: false,
            };
        if (mode === "digest") {
          const body = bashTwin ? bashTwin.output ?? "" : t.results.get(call.id)!.text ?? "";
          rec.excerpt = cap(body, maxExcerpt, (v) => (rec.excerptTruncated = v));
        }
        callRec.result = rec;
      }
      calls.push(callRec);

      if (firstResult === null && ok !== undefined) firstResult = ok;
      if (ok === false) t.flags.failedCalls++;
      if (isVerificationCall(call.name, isBash ? (args.command as string) : undefined)) {
        t.flags.verificationMoves++;
      }
      const p = pathFromArgs(call.name, args);
      if (p) t.flags.editedFiles++;

      // update the redo ledger
      if (prior) {
        prior.count++;
        if (ok === false) prior.sawFailure = true;
        if (ok !== undefined) prior.lastOk = ok;
      } else {
        t.redoKeys.set(key, {
          count: 1,
          sawFailure: ok === false,
          lastOk: ok === undefined ? undefined : ok,
        });
      }
    }

    // orphan toolResults with no matching call in the turn (defensive)
    for (const [callId, r] of t.results) {
      if (consumedResults.has(callId)) continue;
      const rec: DigestToolResult = {
        entryId: r.entryId,
        ok: r.ok,
        excerpt: "",
        excerptTruncated: false,
      };
      if (mode === "digest") {
        rec.excerpt = cap(r.text ?? "", maxExcerpt, (v) => (rec.excerptTruncated = v));
      }
      calls.push({
        name: r.toolName ?? "toolResult",
        id: callId,
        entryId: r.entryId,
        argsTruncated: false,
        redo: 0,
        redoHadFailure: false,
        result: rec,
      });
      if (r.ok === false) t.flags.failedCalls++;
    }
    // interactive bash runs (no model tool call)
    for (const [command, b] of t.bashExecs) {
      if (consumedBash.has(command)) continue;
      const ok = b.exitCode === 0;
      calls.push({
        name: "bash",
        id: "",
        entryId: b.entryId,
        args: mode === "signals" ? undefined : stableStringify({ command }),
        argsTruncated: false,
        interactive: true,
        redo: 0,
        redoHadFailure: false,
        result: {
          entryId: b.entryId,
          ok,
          exitCode: b.exitCode,
          excerpt: mode === "digest" ? cap(b.output ?? "", maxExcerpt, () => {}) : "",
          excerptTruncated: false,
        },
      });
      if (ok === false) t.flags.failedCalls++;
      if (isVerificationCall("bash", command)) t.flags.verificationMoves++;
    }

    // interactive bash redos are tracked separately; model-call redos above
    let redos = 0;
    let recoveries = 0;
    for (const h of t.redoKeys.values()) {
      if (h.count >= 2) {
        redos += h.count - 1;
        if (h.sawFailure && h.lastOk === true) recoveries++;
      }
    }

    t.flags.redos = redos;
    t.flags.recoveries = recoveries;
    t.flags.firstTrySuccess = firstResult;
    t.flags.toolCalls = calls.length;
    t.flags.editedThenVerified = t.flags.editedFiles > 0 && t.flags.verificationMoves > 0;
    t.flags.hadError = t.flags.hadError || t.flags.failedCalls > 0;
    t.flags.hadAnswer = t.assistants.some((m) => (m.answerChars ?? 0) > 0);
    const lastAsst = t.assistants[t.assistants.length - 1];
    // Missing stopReason is only "clean" when the last assistant opened no tools
    // (legacy / incomplete rows); tool-calling messages without a stop reason
    // must not read as a finished answer.
    const lastOpenedTools = Boolean(
      lastAsst && t.pendingCalls.some((p) => p.entryId === lastAsst.entryId),
    );
    t.flags.closedWithAnswer = Boolean(
      lastAsst &&
        (lastAsst.answerChars ?? 0) > 0 &&
        !isErrorStop(lastAsst.stopReason) &&
        !isToolUseStop(lastAsst.stopReason) &&
        (lastAsst.stopReason
          ? isCleanAnswerStop(lastAsst.stopReason)
          : !lastOpenedTools),
    );

    let durationMs: number | undefined;
    if (t.startedAt && t.endedAt) {
      const a = Date.parse(t.startedAt);
      const b = Date.parse(t.endedAt);
      if (Number.isFinite(a) && Number.isFinite(b)) durationMs = Math.max(0, b - a);
    }

    return {
      turn: t.turn,
      prompt: mode === "signals" ? undefined : t.prompt,
      promptEntryId: t.promptEntryId,
      promptTruncated: t.promptTruncated,
      assistantMessages: mode === "signals" ? [] : t.assistants,
      toolCalls: calls,
      events: t.events,
      flags: t.flags,
      tokensIn: t.tokensIn,
      tokensOut: t.tokensOut,
      cost: t.cost,
      startedAt: t.startedAt,
      endedAt: t.endedAt,
      durationMs,
    };
  });

  // divergences with their fork turn
  const divergences: DigestDivergence[] = computeDivergences(session.entries).map((d) => ({
    rootId: d.rootId,
    forkId: d.forkId,
    entries: d.entries,
    chars: d.chars,
    hasSummary: d.hasSummary,
    firstThinking: d.firstThinking,
    toolNames: d.toolNames,
    turn: d.forkId ? (idToTurn.get(d.forkId) ?? 0) + 1 : 0,
  }));

  // meta sums reflect the full main branch regardless of mode (builders are
  // pre-prune; finalized turns are pruned for signals mode)
  const thinkingChars = turns.reduce(
    (a, t) => a + t.assistants.reduce((b, m) => b + m.thinkingChars, 0),
    0,
  );
  const answerChars = turns.reduce(
    (a, t) => a + t.assistants.reduce((b, m) => b + m.answerChars, 0),
    0,
  );
  const truncatedThinking = turns.reduce(
    (a, t) => a + t.assistants.filter((m) => m.thinkingTruncated).length,
    0,
  );
  const truncatedAnswers = turns.reduce(
    (a, t) => a + t.assistants.filter((m) => m.answerTruncated).length,
    0,
  );

  const note = [
    `Main branch only, grouped into ${finalized.length} turn(s); abandoned branches appear in the divergences section.`,
    "Each turn pairs the user prompt with assistant answers, tool outcomes, and flags (hadAnswer, closedWithAnswer, firstTrySuccess, redos, recoveries, verificationMoves, editedThenVerified, failedCalls).",
    "Turn tokens/cost cover conversation usage; compaction and branch_summary usage is included in the top-level stats.",
    "Capped fields are flagged (truncatedThinking / truncatedAnswers / argsTruncated / excerptTruncated) — the raw transcript endpoint (/api/sessions/<id>) carries the full text.",
    "Signatures cover all entries; turns cover the main branch.",
  ].join(" ");

  return {
    kind: "digest",
    mode,
    session: {
      id: session.id,
      name: session.name,
      cwd: session.cwd,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      parentSession: session.parentSession,
    },
    stats: {
      messageCount: session.messageCount,
      assistantCount: session.assistantCount,
      toolCallCount: session.toolCallCount,
      thinkingBlocks: session.thinkingBlocks,
      thinkingChars: session.thinkingChars,
      responseChars: session.responseChars,
      tokensIn: session.tokensIn,
      tokensOut: session.tokensOut,
      cost: session.cost,
      models: session.models,
      providers: session.providers,
      hasBranches: session.hasBranches,
    },
    signatures: session.signatures,
    divergences,
    turns: finalized,
    meta: {
      entryCount: main.length,
      turns: finalized.length,
      thinkingChars,
      answerChars,
      truncatedThinking,
      truncatedAnswers,
      maxThinkingChars: maxThinking,
      mode,
      note,
    },
  };
}
