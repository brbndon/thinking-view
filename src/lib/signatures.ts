/**
 * Deterministic failure signatures computed from parsed entries — no LLM in
 * the loop. Heuristic signals for cross-session pattern mining: an agent
 * reading /api/sessions uses them to spot recurring failures, redo loops,
 * and file churn, and the archive aggregate sums them across sessions.
 * Client-safe: imports only types.
 */
import type { ParsedEntry } from "./sessions.ts";

export interface FailureSignatures {
  /** toolResult entries flagged isError, plus bashExecution with nonzero exit code */
  failedCalls: number;
  /** failing tool name → failed call count, descending, capped at 10 */
  failedTools: [string, number][];
  /** tool outputs matching known error markers (heuristic) */
  errorOutputs: number;
  /** repeated identical tool invocations: 2nd+ occurrence of the same tool+args */
  redoLoops: number;
  /** tool name → duplicated invocations, descending, capped at 10 */
  redoTools: [string, number][];
  /** redo loops whose final attempt succeeded — recovery moves that worked */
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

/** "no errors" / "0 errors" / "without errors" read as success, not failure. */
function hasErrorMarkers(text: string): boolean {
  if (!text) return false;
  if (/\b(?:no|zero|0|without|none)\s+errors?\b/i.test(text)) return false;
  return ERROR_MARKERS.test(text);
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

/** Extract the primary file path from a tool call's arguments, if it has one. */
function pathFromArgs(tool: string, args: Record<string, unknown>): string | null {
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
    if (v.includes("/") || /\.[a-z0-9]{1,8}$/i.test(v)) return v;
  }
  return null;
}

const CAP = 10;

function sortedDesc(map: Map<string, number>, cap: number): [string, number][] {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, cap);
}

export function computeFailureSignatures(entries: ParsedEntry[]): FailureSignatures {
  const failedByTool = new Map<string, number>();
  const redoByKey = new Map<string, { name: string; count: number; succeeded?: boolean }>();
  const churnByPath = new Map<string, number>();
  // pair tool calls with their results: toolCallId → succeeded (no result = unknown)
  const results = new Map<string, boolean>();
  for (const e of entries) {
    if (e.role === "toolResult" && e.toolCallId) {
      results.set(e.toolCallId, e.isError !== true);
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
      if (e.isError === true) {
        failedCalls++;
        failedByTool.set(tool, (failedByTool.get(tool) ?? 0) + 1);
      }
      if (hasErrorMarkers(e.text ?? "")) errorOutputs++;
    } else if (e.role === "bashExecution") {
      if (typeof e.exitCode === "number" && e.exitCode !== 0) {
        failedCalls++;
        failedByTool.set("bash", (failedByTool.get("bash") ?? 0) + 1);
      }
      if (hasErrorMarkers(e.output ?? "")) errorOutputs++;
      // treat a bashExecution as a "bash" tool call for redo detection:
      // repeating the same shell command is the classic retry loop
      if (e.command) {
        const key = "bash\n" + JSON.stringify({ command: e.command });
        const hit = redoByKey.get(key);
        if (hit) hit.count++;
        else redoByKey.set(key, { name: "bash", count: 1 });
        const cur = redoByKey.get(key);
        if (cur) cur.succeeded = e.exitCode === 0;
      }
    }

    for (const t of e.toolCalls ?? []) {
      const key = t.name + "\n" + JSON.stringify(t.arguments ?? {});
      const hit = redoByKey.get(key);
      if (hit) hit.count++;
      else redoByKey.set(key, { name: t.name, count: 1 });
      const cur = redoByKey.get(key);
      if (cur && results.has(t.id)) cur.succeeded = results.get(t.id);
      const p = pathFromArgs(t.name, t.arguments ?? {});
      if (p) churnByPath.set(p, (churnByPath.get(p) ?? 0) + 1);
    }
  }

  let redoLoops = 0;
  const redoByTool = new Map<string, number>();
  const recoveryByTool = new Map<string, number>();
  for (const { name, count, succeeded } of redoByKey.values()) {
    if (count >= 2) {
      redoLoops += count - 1;
      redoByTool.set(name, (redoByTool.get(name) ?? 0) + count - 1);
      if (succeeded === true) {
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
