import test from "node:test";
import assert from "node:assert/strict";
import {
  computeFailureSignatures,
  aggregateFailureSignatures,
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

test("signatures: error markers are heuristic and ignore success phrasing", () => {
  const sig = computeFailureSignatures([
    entry({ role: "toolResult", text: "× Failed to compile\n./src/a.css:7 — bad selector" }),
    entry({ role: "toolResult", text: "npm ERR! code ENOENT" }),
    entry({ role: "toolResult", text: "build passed with 0 errors" }),
    entry({ role: "toolResult", text: "compiled successfully — no errors" }),
    entry({ role: "toolResult", text: "plain output, nothing notable" }),
  ]);
  assert.equal(sig.errorOutputs, 2);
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
  ]);
  assert.deepEqual(sig.churnFiles, [["src/app/settings.tsx", 3]]);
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

test("signatures: redo loops whose final attempt succeeded are recoveries", () => {
  const sig = computeFailureSignatures([
    entry({ role: "bashExecution", command: "npm run build", exitCode: 1, output: "error" }),
    entry({ role: "bashExecution", command: "npm run build", exitCode: 0, output: "ok" }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "a", name: "bash", arguments: { command: "npm test" } }],
    }),
    entry({ role: "toolResult", toolCallId: "a", toolName: "bash", isError: true }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "b", name: "bash", arguments: { command: "npm test" } }],
    }),
    entry({ role: "toolResult", toolCallId: "b", toolName: "bash", isError: false, text: "ok" }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "c", name: "bash", arguments: { command: "npm run lint" } }],
    }),
    entry({ role: "toolResult", toolCallId: "c", toolName: "bash", isError: true, text: "error" }),
    entry({
      role: "assistant",
      toolCalls: [{ id: "d", name: "bash", arguments: { command: "npm run lint" } }],
    }),
    entry({ role: "toolResult", toolCallId: "d", toolName: "bash", isError: true, text: "error" }),
  ]);
  assert.equal(sig.redoLoops, 3); // build x2, test x2, lint x2
  assert.equal(sig.recoveries, 2); // build + test resolved; lint never succeeded
  assert.deepEqual(sig.recoveryTools, [
    ["bash", 2],
  ]);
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
