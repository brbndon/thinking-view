import test from "node:test";
import assert from "node:assert/strict";
import {
  computeFailureSignatures,
  aggregateFailureSignatures,
  stableStringify,
  type FailureSignatures,
} from "./signatures.ts";
import type { ParsedEntry } from "./sessions.ts";

function entry(partial: Partial<ParsedEntry>): ParsedEntry {
  return {
    id: "x",
    parentId: null,
    timestamp: "2025-01-01T00:00:00Z",
    kind: "message",
    depth: 0,
    onMain: true,
    ...partial,
  };
}

const EMPTY_SIG: FailureSignatures = {
  failedCalls: 0,
  failedTools: [],
  errorOutputs: 0,
  redoLoops: 0,
  redoTools: [],
  recoveries: 0,
  recoveryTools: [],
  churnFiles: [],
  compactions: 0,
  branchSummaries: 0,
  offMainEntries: 0,
};

test("signatures: empty entries produce an empty signature set", () => {
  assert.deepEqual(computeFailureSignatures([]), EMPTY_SIG);
});

test("signatures: flags error tool results and failed bash executions", () => {
  const sig = computeFailureSignatures([
    entry({ role: "toolResult", toolName: "grep", isError: true, text: "no match" }),
    entry({ role: "toolResult", toolName: "grep", isError: true, text: "no match" }),
    entry({ role: "toolResult", toolName: "read_file", isError: false, text: "ok" }),
    entry({ role: "bashExecution", command: "npm test", exitCode: 2, output: "failures" }),
    entry({ role: "bashExecution", command: "ls", exitCode: 0, output: "src" }),
  ]);
  assert.equal(sig.failedCalls, 3);
  assert.deepEqual(sig.failedTools, [
    ["grep", 2],
    ["bash", 1],
  ]);
});

test("signatures: bash pairing counts a same-command run once (no double-count)", () => {
  // A bashExecution for a command plus that command's toolCall/toolResult
  // pair counts once — the bashExecution is the authoritative outcome.
  const ok = computeFailureSignatures([
    entry({
      role: "assistant",
      toolCalls: [{ id: "c1", name: "bash", arguments: { command: "npm test" } }],
    }),
    entry({
      role: "toolResult",
      toolCallId: "c1",
      toolName: "bash",
      isError: false,
      text: "ok",
    }),
    entry({ role: "bashExecution", command: "npm test", exitCode: 0, output: "ok" }),
  ]);
  assert.equal(ok.failedCalls, 0);
  assert.equal(ok.redoLoops, 0, "a single successful run is not a redo");
  assert.equal(ok.recoveries, 0, "no failure → not a recovery");
  assert.equal(ok.errorOutputs, 0);

  const failed = computeFailureSignatures([
    entry({
      role: "assistant",
      toolCalls: [{ id: "c1", name: "bash", arguments: { command: "npm test" } }],
    }),
    entry({
      role: "toolResult",
      toolCallId: "c1",
      toolName: "bash",
      isError: true,
      text: "ERROR: boom",
    }),
    entry({ role: "bashExecution", command: "npm test", exitCode: 1, output: "ERROR: boom" }),
  ]);
  assert.equal(failed.failedCalls, 1, "one failure, not two");
  assert.deepEqual(failed.failedTools, [["bash", 1]]);
  assert.equal(failed.errorOutputs, 1, "error marker counted once");
  assert.equal(failed.redoLoops, 0);
});

test("signatures: mixed session — a bashExecution twin suppresses only its own command", () => {
  // An interactive `!`/`!!` run (bashExecution) and a model bash tool call
  // with a DIFFERENT command coexist. Only the same-command pair is
  // suppressed; the tool-call-only run still counts its failure.
  const sig = computeFailureSignatures([
    entry({ role: "bashExecution", command: "echo hi", exitCode: 0, output: "hi" }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "c1", name: "bash", arguments: { command: "npm run build" } }],
    }),
    entry({
      role: "toolResult",
      toolCallId: "c1",
      toolName: "bash",
      isError: true,
      text: "ERROR: build failed",
    }),
    // the twin itself: same command as the bashExecution → not double-counted
    entry({
      role: "assistant",
      toolCalls: [{ id: "c2", name: "bash", arguments: { command: "echo hi" } }],
    }),
    entry({
      role: "toolResult",
      toolCallId: "c2",
      toolName: "bash",
      isError: true,
      text: "ERROR: ignored — the bashExecution is authoritative for echo hi",
    }),
  ]);
  assert.equal(sig.failedCalls, 1, "tool-call-only bash failure counts; the twin does not");
  assert.equal(sig.errorOutputs, 1, "only the tool-call-only run's error marker counts");
  assert.equal(sig.redoLoops, 0, "one run of each command is not a redo");
});

test("signatures: error markers are heuristic; mixed '0 errors' still flags real errors", () => {
  const sig = computeFailureSignatures([
    entry({ role: "toolResult", text: "× Failed to compile\n./src/a.css:7 — bad selector" }),
    entry({ role: "toolResult", text: "npm ERR! code ENOENT" }),
    entry({ role: "toolResult", text: "build passed with 0 errors" }),
    entry({ role: "toolResult", text: "compiled successfully — no errors" }),
    entry({ role: "toolResult", text: "plain output, nothing notable" }),
    entry({ role: "toolResult", text: "ERROR: unresolved import\n0 errors" }),
  ]);
  assert.equal(sig.errorOutputs, 3);
});

test("signatures: counts redo loops on identical invocations only", () => {
  const sig = computeFailureSignatures([
    entry({
      role: "assistant",
      toolCalls: [{ id: "a", name: "read_file", arguments: { path: "src/a.ts" } }],
    }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "b", name: "read_file", arguments: { path: "src/a.ts" } }],
    }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "c", name: "read_file", arguments: { path: "src/b.ts" } }],
    }),
    entry({ role: "bashExecution", command: "npm run build", exitCode: 1 }),
    entry({ role: "bashExecution", command: "npm run build", exitCode: 0 }),
  ]);
  assert.equal(sig.redoLoops, 2); // read_file x2 (1 repeat) + bash x2 (1 repeat)
  assert.deepEqual(sig.redoTools, [
    ["read_file", 1],
    ["bash", 1],
  ]);
});

test("signatures: argument key order does not split redo keys", () => {
  const sig = computeFailureSignatures([
    entry({
      role: "assistant",
      toolCalls: [{ id: "a", name: "read_file", arguments: { path: "x", offset: 1 } }],
    }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "b", name: "read_file", arguments: { offset: 1, path: "x" } }],
    }),
  ]);
  assert.equal(sig.redoLoops, 1);
  assert.equal(stableStringify({ path: "x", offset: 1 }), stableStringify({ offset: 1, path: "x" }));
});

test("signatures: three identical calls count as two redo loops", () => {
  const sig = computeFailureSignatures([
    entry({
      role: "assistant",
      toolCalls: [{ id: "a", name: "bash", arguments: { command: "npm i" } }],
    }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "b", name: "bash", arguments: { command: "npm i" } }],
    }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "c", name: "bash", arguments: { command: "npm i" } }],
    }),
  ]);
  assert.equal(sig.redoLoops, 2);
  assert.deepEqual(sig.redoTools, [["bash", 2]]);
});

test("signatures: pathFromArgs accepts dotfiles but never bare . / .. / flags", () => {
  const run = (path: string) =>
    computeFailureSignatures([
      entry({ role: "assistant", toolCalls: [{ id: "a", name: "edit_file", arguments: { path } }] }),
      entry({ role: "assistant", toolCalls: [{ id: "b", name: "edit_file", arguments: { path } }] }),
      entry({ role: "assistant", toolCalls: [{ id: "c", name: "edit_file", arguments: { path } }] }),
    ]).churnFiles;
  assert.deepEqual(run(".gitignore"), [[".gitignore", 3]], "bare dotfile counts");
  assert.deepEqual(run("..tool-versions"), [["..tool-versions", 3]], "double-dot filename counts");
  assert.deepEqual(run("."), [], "bare . is not a file");
  assert.deepEqual(run(".."), [], "bare .. is not a file");
  assert.deepEqual(run("..."), [], "bare ... is not a file");
  assert.deepEqual(run("-flag"), [], "flag-like value is not a file");
  assert.deepEqual(run(".github/workflows/ci.yml"), [[".github/workflows/ci.yml", 3]], "slashed dotfile path counts");
});

test("signatures: flags file churn at three or more touches", () => {
  const edit = (id: string) =>
    entry({
      role: "assistant",
      toolCalls: [{ id, name: "edit_file", arguments: { path: "src/app/settings.tsx" } }],
    });
  const sig = computeFailureSignatures([
    edit("a"),
    edit("b"),
    edit("c"),
    entry({
      role: "assistant",
      toolCalls: [
        { id: "d", name: "write_file", arguments: { filePath: "src/lib/other.ts" } },
        { id: "e", name: "write_file", arguments: { filePath: "src/lib/other.ts" } },
      ],
    }),
    entry({
      role: "assistant",
      toolCalls: [
        { id: "f", name: "grep", arguments: { pattern: "theme", path: "src" } },
      ],
    }),
    // bare root filenames count too
    entry({
      role: "assistant",
      toolCalls: [
        { id: "g", name: "edit_file", arguments: { path: "Makefile" } },
        { id: "h", name: "edit_file", arguments: { path: "Makefile" } },
        { id: "i", name: "edit_file", arguments: { path: "Makefile" } },
      ],
    }),
  ]);
  assert.deepEqual(sig.churnFiles, [
    ["src/app/settings.tsx", 3],
    ["Makefile", 3],
  ]);
});

test("signatures: counts compactions, branch summaries, and off-main entries", () => {
  const sig = computeFailureSignatures([
    entry({ kind: "compaction", summary: "ctx" }),
    entry({ kind: "compaction", summary: "ctx2" }),
    entry({ kind: "branch_summary", summary: "dropped idea" }),
    entry({ id: "o1", onMain: false, role: "assistant" }),
    entry({ id: "o2", onMain: false, role: "toolResult", toolName: "bash", isError: true }),
  ]);
  assert.equal(sig.compactions, 2);
  assert.equal(sig.branchSummaries, 1);
  assert.equal(sig.offMainEntries, 2);
  assert.equal(sig.failedCalls, 1);
});

test("signatures: recoveries require a failed attempt then final success", () => {
  // bashExecution path (when present, bash toolCalls are not double-counted)
  const viaBashExec = computeFailureSignatures([
    entry({ role: "bashExecution", command: "npm run build", exitCode: 1, output: "error" }),
    entry({ role: "bashExecution", command: "npm run build", exitCode: 0, output: "ok" }),
    // all-success re-run → redo, not recovery
    entry({ role: "bashExecution", command: "npm test", exitCode: 0, output: "ok" }),
    entry({ role: "bashExecution", command: "npm test", exitCode: 0, output: "ok" }),
  ]);
  assert.equal(viaBashExec.redoLoops, 2);
  assert.equal(viaBashExec.recoveries, 1); // build only
  assert.deepEqual(viaBashExec.recoveryTools, [["bash", 1]]);

  // toolCall + toolResult path (no bashExecution in the session)
  const viaTools = computeFailureSignatures([
    // fail then succeed → recovery
    entry({
      role: "assistant",
      toolCalls: [{ id: "a", name: "edit_file", arguments: { path: "a.ts" } }],
    }),
    entry({ role: "toolResult", toolCallId: "a", toolName: "edit_file", isError: true }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "b", name: "edit_file", arguments: { path: "a.ts" } }],
    }),
    entry({ role: "toolResult", toolCallId: "b", toolName: "edit_file", isError: false, text: "ok" }),
    // fail then fail → redo, not recovery
    entry({
      role: "assistant",
      toolCalls: [{ id: "c", name: "grep", arguments: { pattern: "x" } }],
    }),
    entry({ role: "toolResult", toolCallId: "c", toolName: "grep", isError: true, text: "error" }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "d", name: "grep", arguments: { pattern: "x" } }],
    }),
    entry({ role: "toolResult", toolCallId: "d", toolName: "grep", isError: true, text: "error" }),
    // succeed then succeed → redo, NOT recovery
    entry({
      role: "assistant",
      toolCalls: [{ id: "e", name: "read_file", arguments: { path: "a.ts" } }],
    }),
    entry({ role: "toolResult", toolCallId: "e", toolName: "read_file", isError: false }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "f", name: "read_file", arguments: { path: "a.ts" } }],
    }),
    entry({ role: "toolResult", toolCallId: "f", toolName: "read_file", isError: false }),
  ]);
  assert.equal(viaTools.redoLoops, 3); // edit, grep, read
  assert.equal(viaTools.recoveries, 1); // edit only
  assert.deepEqual(viaTools.recoveryTools, [["edit_file", 1]]);
});

test("signatures: killed bash (exitCode null) is not a failure", () => {
  const sig = computeFailureSignatures([
    entry({
      role: "bashExecution",
      command: "sleep 999",
      exitCode: undefined,
      output: "",
    }),
  ]);
  assert.equal(sig.failedCalls, 0);
});

test("aggregate: sums signatures and builds top lists across sessions", () => {
  const s1: FailureSignatures = {
    ...EMPTY_SIG,
    failedCalls: 2,
    failedTools: [["bash", 2]],
    errorOutputs: 1,
    redoLoops: 1,
    redoTools: [["bash", 1]],
    recoveries: 1,
    recoveryTools: [["bash", 1]],
    churnFiles: [["src/a.ts", 3]],
  };
  const s2: FailureSignatures = {
    ...EMPTY_SIG,
    failedCalls: 1,
    failedTools: [["grep", 1]],
    redoLoops: 2,
    redoTools: [["grep", 2]],
    recoveries: 2,
    recoveryTools: [["grep", 2]],
    churnFiles: [["src/a.ts", 4]],
    compactions: 1,
  };
  const agg = aggregateFailureSignatures([{ signatures: s1 }, { signatures: s2 }]);
  assert.equal(agg.sessionsWithFailures, 2);
  assert.equal(agg.failedCalls, 3);
  assert.equal(agg.errorOutputs, 1);
  assert.equal(agg.redoLoops, 3);
  assert.equal(agg.recoveries, 3);
  assert.equal(agg.compactions, 1);
  assert.equal(agg.offMainEntries, 0);
  assert.deepEqual(agg.topFailedTools, [
    ["bash", 2],
    ["grep", 1],
  ]);
  assert.deepEqual(agg.topRedoTools, [
    ["grep", 2],
    ["bash", 1],
  ]);
  assert.deepEqual(agg.topRecoveryTools, [
    ["grep", 2],
    ["bash", 1],
  ]);
  assert.deepEqual(agg.topChurnFiles, [["src/a.ts", 7]]);
});

test("aggregate: sessions without failures are not counted as failing", () => {
  const agg = aggregateFailureSignatures([{ signatures: EMPTY_SIG }]);
  assert.equal(agg.sessionsWithFailures, 0);
  assert.equal(agg.failedCalls, 0);
});
