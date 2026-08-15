/**
 * Deterministic failure signatures computed from parsed entries — no LLM in
 * the loop. Heuristic signals for cross-session pattern mining: an agent
 * reading /api/sessions uses them to spot recurring failures, redo loops,
 * and file churn, and the archive aggregate sums them across sessions.
 * Client-safe: imports only types.
 *
 * Limits (read before treating numbers as "the model failed"):
 * - redoLoops count any identical tool+args re-invocation (2nd+), including
 *   intentional re-reads and successful re-runs — they are NOT failure-gated.
 * - recoveries require ≥1 failed attempt in the loop AND a final success.
 * - Arguments are canonicalized (sorted keys) so key order does not split loops.
 * - bashExecution entries are pi's records of interactive `!`/`!!` runs
 *   (model bash tool calls are toolCall + toolResult entries). When a
 *   bashExecution exists for a command, it is treated as the authoritative
 *   outcome for that command: that command's toolCall/toolResult pair is
 *   not counted for failures, error markers, or redos. Pairing is per
 *   command, so tool-call-only bash runs (no same-command bashExecution)
 *   still count normally. Residual: when a model bash call and an
 *   interactive `!` run share a command, only the bashExecution outcome
 *   is counted.
 */
import type { ParsedEntry } from "./sessions.ts";

export interface FailureSignatures {
  /** toolResult entries flagged isError, plus bashExecution with nonzero exit code */
  failedCalls: number;
  /** failing tool name → failed call count, descending, capped at 10 */
  failedTools: [string, number][];
  /** tool outputs matching known error markers (heuristic) */
  errorOutputs: number;
  /** repeated identical tool invocations: 2nd+ occurrence of the same tool+args (not failure-gated) */
  redoLoops: number;
  /** tool name → duplicated invocations, descending, capped at 10 */
  redoTools: [string, number][];
  /** redo loops with ≥1 failure whose final attempt succeeded */
  recoveries: number;
  /** tool name → resolved redo loops, descending, capped at 10 */
  recoveryTools: [string, number][];
  /** file path → call count for paths touched by >= 3 file-touching tool calls */
  churnFiles: [string, number][];
  compactions: number;
  branchSummaries: number;
  /** entries outside the main branch (abandoned reasoning) */
  offMainEntries: number;
}

export interface ArchiveFailureSignatures {
  sessionsWithFailures: number;
  failedCalls: number;
  errorOutputs: number;
  redoLoops: number;
  recoveries: number;
  compactions: number;
  offMainEntries: number;
  topFailedTools: [string, number][];
  topRedoTools: [string, number][];
  topRecoveryTools: [string, number][];
  topChurnFiles: [string, number][];
}

/** Text markers that usually mean a tool output carried a failure. */
const ERROR_MARKERS =
  /\b(?:error|failed|failure|exception|traceback|enoent|fatal|segmentation fault|command not found|npm err|exit status|timed out|timeout|permission denied|access denied|refused|cannot find module|cannot resolve module|syntax error|undefined is not a function)\b/i;

/**
 * "no errors" / "0 errors" / "without errors" read as success phrasing.
 * Strip those spans first so mixed output like "ERROR: … 0 errors" still flags.
 */
function hasErrorMarkers(text: string): boolean {
  if (!text) return false;
  const stripped = text.replace(/\b(?:no|zero|0|without|none)\s+errors?\b/gi, " ");
  return ERROR_MARKERS.test(stripped);
}

const FILE_TOOL_HINTS = ["edit", "write", "patch", "create", "delete", "rename", "move"];
const FILE_ARG_KEYS = [
  "path",
  "file",
  "filePath",
  "filename",
  "oldPath",
  "newPath",
  "target",
  "source",
  "dest",
];

/** Stable JSON so {a,b} and {b,a} hash to the same redo key. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** Extract the primary file path from a tool call's arguments, if it has one. */
export function pathFromArgs(tool: string, args: Record<string, unknown>): string | null {
  const name = tool.toLowerCase();
  const isFileTool =
    name === "apply_patch" ||
    name === "rm" ||
    name === "mv" ||
    name === "touch" ||
    FILE_TOOL_HINTS.some((h) => name.includes(h));
  if (!isFileTool) return null;
  for (const key of FILE_ARG_KEYS) {
    const v = args[key];
    if (typeof v !== "string" || !v || v.length > 200 || v.startsWith("-")) continue;
    // paths with a slash, a file extension, or a bare root filename
    // (Makefile, LICENSE, .gitignore, ..tool-versions) — but never bare
    // "." / ".." / "..." or flag-like strings
    if (
      v.includes("/") ||
      /\.[a-z0-9]{1,8}$/i.test(v) ||
      /^\.{0,2}[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v)
    ) {
      return v;
    }
  }
  return null;
}

const CAP = 10;

function sortedDesc(map: Map<string, number>, cap: number): [string, number][] {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, cap);
}

interface RedoHit {
  name: string;
  count: number;
  succeeded?: boolean;
  sawFailure: boolean;
}

function bumpRedo(
  map: Map<string, RedoHit>,
  key: string,
  name: string,
  outcome: { failed?: boolean; succeeded?: boolean },
): void {
  let hit = map.get(key);
  if (!hit) {
    hit = { name, count: 0, sawFailure: false };
    map.set(key, hit);
  }
  hit.count++;
  if (outcome.failed) hit.sawFailure = true;
  if (outcome.succeeded !== undefined) hit.succeeded = outcome.succeeded;
  if (outcome.failed) hit.succeeded = false;
}

export function computeFailureSignatures(entries: ParsedEntry[]): FailureSignatures {
  const failedByTool = new Map<string, number>();
  const redoByKey = new Map<string, RedoHit>();
  const churnByPath = new Map<string, number>();
  // pair tool calls with their results: toolCallId → succeeded (no result = unknown)
  const results = new Map<string, boolean>();
  // bash toolCall id → command, and the set of commands that have a
  // bashExecution record. A bash toolCall/toolResult is only skipped when its
  // command also has a bashExecution twin (the documented triple) — per
  // command, not session-global, so tool-call-only bash runs still count.
  const toolCallCommands = new Map<string, string>();
  const bashExecCommands = new Set<string>();

  for (const e of entries) {
    if (e.role === "toolResult" && e.toolCallId) {
      results.set(e.toolCallId, e.isError !== true);
    }
    if (e.role === "bashExecution" && typeof e.command === "string" && e.command) {
      bashExecCommands.add(e.command);
    }
    for (const t of e.toolCalls ?? []) {
      if (t.name === "bash" && typeof t.arguments?.command === "string") {
        toolCallCommands.set(t.id, t.arguments.command);
      }
    }
  }
  let failedCalls = 0;
  let errorOutputs = 0;
  let compactions = 0;
  let branchSummaries = 0;
  let offMainEntries = 0;

  for (const e of entries) {
    if (e.kind === "compaction") compactions++;
    else if (e.kind === "branch_summary") branchSummaries++;
    if (!e.onMain) offMainEntries++;

    if (e.role === "toolResult") {
      const tool = e.toolName || "tool";
      // skip only when this result has a bashExecution twin for the same
      // command — the bashExecution is authoritative for that run
      const pairedCommand = toolCallCommands.get(e.toolCallId ?? "");
      if (!(tool === "bash" && pairedCommand !== undefined && bashExecCommands.has(pairedCommand))) {
        if (e.isError === true) {
          failedCalls++;
          failedByTool.set(tool, (failedByTool.get(tool) ?? 0) + 1);
        }
        if (hasErrorMarkers(e.text ?? "")) errorOutputs++;
      }
    } else if (e.role === "bashExecution") {
      // exitCode null/undefined (killed/cancelled) is not a counted failure
      const failed = typeof e.exitCode === "number" && e.exitCode !== 0;
      const succeeded = e.exitCode === 0;
      if (failed) {
        failedCalls++;
        failedByTool.set("bash", (failedByTool.get("bash") ?? 0) + 1);
      }
      if (hasErrorMarkers(e.output ?? "")) errorOutputs++;
      if (e.command) {
        const key = "bash\n" + stableStringify({ command: e.command });
        bumpRedo(redoByKey, key, "bash", { failed, succeeded });
      }
    }

    for (const t of e.toolCalls ?? []) {
      // skip a bash toolCall for redo only when the same command has a
      // bashExecution twin (that record drives the redo key instead)
      const bashTwin =
        t.name === "bash" &&
        typeof t.arguments?.command === "string" &&
        bashExecCommands.has(t.arguments.command);
      if (!bashTwin) {
        const key = t.name + "\n" + stableStringify(t.arguments ?? {});
        const ok = results.has(t.id) ? results.get(t.id) : undefined;
        bumpRedo(redoByKey, key, t.name, {
          failed: ok === false,
          succeeded: ok === true ? true : ok === false ? false : undefined,
        });
      }
      const p = pathFromArgs(t.name, t.arguments ?? {});
      if (p) churnByPath.set(p, (churnByPath.get(p) ?? 0) + 1);
    }
  }

  let redoLoops = 0;
  const redoByTool = new Map<string, number>();
  const recoveryByTool = new Map<string, number>();
  for (const { name, count, succeeded, sawFailure } of redoByKey.values()) {
    if (count >= 2) {
      redoLoops += count - 1;
      redoByTool.set(name, (redoByTool.get(name) ?? 0) + count - 1);
      // recovery: at least one failure in the loop, and the last attempt won
      if (sawFailure && succeeded === true) {
        recoveryByTool.set(name, (recoveryByTool.get(name) ?? 0) + 1);
      }
    }
  }

  const churn = [...churnByPath.entries()].filter(([, n]) => n >= 3);

  return {
    failedCalls,
    failedTools: sortedDesc(failedByTool, CAP),
    errorOutputs,
    redoLoops,
    redoTools: sortedDesc(redoByTool, CAP),
    recoveries: [...recoveryByTool.values()].reduce((a, b) => a + b, 0),
    recoveryTools: sortedDesc(recoveryByTool, CAP),
    churnFiles: churn.sort((a, b) => b[1] - a[1]).slice(0, CAP),
    compactions,
    branchSummaries,
    offMainEntries,
  };
}

export function aggregateFailureSignatures(
  sessions: { signatures: FailureSignatures }[],
): ArchiveFailureSignatures {
  const failedTools = new Map<string, number>();
  const redoTools = new Map<string, number>();
  const recoveryTools = new Map<string, number>();
  const churn = new Map<string, number>();
  let sessionsWithFailures = 0;
  let failedCalls = 0;
  let errorOutputs = 0;
  let redoLoops = 0;
  let recoveries = 0;
  let compactions = 0;
  let offMainEntries = 0;

  for (const s of sessions) {
    const sig = s.signatures;
    failedCalls += sig.failedCalls;
    errorOutputs += sig.errorOutputs;
    redoLoops += sig.redoLoops;
    recoveries += sig.recoveries;
    compactions += sig.compactions;
    offMainEntries += sig.offMainEntries;
    if (sig.failedCalls + sig.errorOutputs > 0) sessionsWithFailures++;
    for (const [tool, n] of sig.failedTools) {
      failedTools.set(tool, (failedTools.get(tool) ?? 0) + n);
    }
    for (const [tool, n] of sig.redoTools) {
      redoTools.set(tool, (redoTools.get(tool) ?? 0) + n);
    }
    for (const [tool, n] of sig.recoveryTools) {
      recoveryTools.set(tool, (recoveryTools.get(tool) ?? 0) + n);
    }
    for (const [p, n] of sig.churnFiles) {
      churn.set(p, (churn.get(p) ?? 0) + n);
    }
  }

  return {
    sessionsWithFailures,
    failedCalls,
    errorOutputs,
    redoLoops,
    recoveries,
    compactions,
    offMainEntries,
    topFailedTools: sortedDesc(failedTools, 5),
    topRedoTools: sortedDesc(redoTools, 5),
    topRecoveryTools: sortedDesc(recoveryTools, 5),
    topChurnFiles: sortedDesc(churn, 5),
  };
}
