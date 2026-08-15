import test from "node:test";
import assert from "node:assert/strict";
import { buildDemoSession } from "./demo.ts";
import { computeTree } from "./tree.ts";
import { computeEntryStats } from "./stats.ts";
import { computeSessionDigest } from "./digest.ts";
import type { ParsedEntry, ParsedSession } from "./sessions.ts";

/** Wrap entries (with tree metadata) into a minimal ParsedSession. */
function makeSession(entries: ParsedEntry[]): ParsedSession {
  const tree = computeTree(entries);
  const stats = computeEntryStats(tree);
  return {
    id: "synthetic",
    relPath: "synthetic.jsonl",
    filePath: "synthetic.jsonl",
    cwd: "/tmp",
    createdAt: stats.createdAt,
    updatedAt: stats.updatedAt,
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
    process: stats.process,
    fileSize: 0,
    entries: tree,
  };
}

const demo = buildDemoSession();
const digest = computeSessionDigest(demo);

test("digest: one turn per user prompt on the main branch", () => {
  assert.equal(digest.turns.length, 1, "demo has one user prompt on main");
  const t = digest.turns[0];
  assert.equal(t.turn, 1);
  assert.equal(t.promptEntryId, "e1");
  assert.ok(t.prompt!.includes("dark mode toggle"), "prompt text carried through");
  assert.equal(t.promptTruncated, false);
});

test("digest: assistant messages carry thinking, answers, models, stop reasons", () => {
  const t = digest.turns[0];
  assert.deepEqual(
    t.assistantMessages.map((m) => m.entryId),
    ["e2", "e4", "e8"],
  );
  assert.ok(t.assistantMessages[0].thinking!.includes("localStorage"));
  assert.ok(t.assistantMessages[0].answer!.includes("theme state"));
  assert.equal(t.assistantMessages[0].model, "anthropic/claude-sonnet-4");
  assert.equal(t.assistantMessages[2].model, "openrouter/deepseek-v4-flash");
  assert.equal(t.assistantMessages[0].stopReason, "tool_use");
  assert.equal(t.assistantMessages[2].stopReason, "stop");
  for (const m of t.assistantMessages) {
    assert.equal(m.thinkingTruncated, false);
    assert.equal(m.answerTruncated, false);
  }
});

test("digest: tool calls carry outcomes resolved by toolCallId", () => {
  const t = digest.turns[0];
  assert.equal(t.toolCalls.length, 2);
  const read = t.toolCalls[0];
  assert.equal(read.name, "read_file");
  assert.equal(read.id, "call_1a");
  assert.equal(read.redo, 0);
  assert.ok(read.result!.ok);
  assert.equal(read.result!.entryId, "e3");
  const edit = t.toolCalls[1];
  assert.equal(edit.name, "edit_file");
  assert.ok(edit.args!.includes("src/app/settings.tsx"));
  assert.ok(edit.result!.excerpt.includes("1 file changed"));
});

test("digest: events record markers with entry ids", () => {
  const t = digest.turns[0];
  const kinds = t.events.map((e) => e.kind);
  assert.ok(kinds.includes("branch_summary"));
  assert.ok(kinds.includes("model_change"));
  assert.ok(kinds.includes("thinking_level_change"));
  assert.ok(kinds.includes("compaction"));
  const comp = t.events.find((e) => e.kind === "compaction")!;
  assert.equal(comp.entryId, "e9");
  assert.match(comp.detail, /8,?200/);
  const mc = t.events.find((e) => e.kind === "model_change")!;
  assert.equal(mc.entryId, "e6");
  assert.match(mc.detail, /deepseek/);
});

test("digest: per-turn flags from deterministic signals", () => {
  const f = digest.turns[0].flags;
  assert.equal(f.hadError, false, "main branch of the demo is clean");
  assert.equal(f.hadAnswer, true, "demo assistants leave answer text");
  assert.equal(f.closedWithAnswer, true, "last demo assistant stopReason is stop");
  assert.equal(f.firstTrySuccess, true, "first tool call succeeded");
  assert.equal(f.toolCalls, 2);
  assert.equal(f.failedCalls, 0);
  assert.equal(f.editedFiles, 1, "edit_file touches src/app/settings.tsx");
  assert.equal(f.verificationMoves, 0);
  assert.equal(f.editedThenVerified, false);
  assert.equal(f.redos, 0);
  assert.equal(f.recoveries, 0);
});

test("digest: turn tokens/cost sum the main-branch conversation usage", () => {
  const t = digest.turns[0];
  assert.equal(t.tokensIn, 8_900, "2400 + 3100 + 3400");
  assert.equal(t.tokensOut, 1_420, "700 + 420 + 300");
  assert.ok(Math.abs(t.cost - 0.019) < 1e-9, "0.008 + 0.009 + 0.002");
});

test("digest: divergences carry the fork turn and first reasoning line", () => {
  assert.equal(digest.divergences.length, 1);
  const d = digest.divergences[0];
  assert.equal(d.rootId, "b1");
  assert.equal(d.forkId, "e4");
  assert.equal(d.turn, 1, "forked inside the only turn");
  assert.equal(d.hasSummary, true);
  assert.equal(d.entries, 3);
  assert.ok(d.firstThinking!.startsWith("Alternative idea"));
  assert.deepEqual(d.toolNames, ["bash"]);
});

test("digest: meta sums match the main-branch thinking", () => {
  const expected = demo.entries
    .filter((e) => e.onMain && e.role === "assistant")
    .reduce((a, e) => a + (e.thinking?.length ?? 0), 0);
  assert.equal(digest.meta.thinkingChars, expected);
  assert.equal(digest.meta.turns, 1);
  assert.equal(digest.meta.entryCount, 11);
  assert.equal(digest.meta.truncatedThinking, 0);
  assert.equal(digest.meta.truncatedAnswers, 0);
});

test("digest: thinking cap truncates and flags, unlimited restores", () => {
  const capped = computeSessionDigest(demo, { maxThinkingChars: 100 });
  const t = capped.turns[0];
  assert.equal(capped.meta.truncatedThinking, 3, "all three demo blocks exceed 100 chars");
  for (const m of t.assistantMessages) {
    assert.equal(m.thinkingTruncated, true);
    assert.ok(m.thinking!.length <= 102, "cut + ellipsis line");
  }
  const uncapped = computeSessionDigest(demo, { maxThinkingChars: 0 });
  assert.equal(uncapped.meta.truncatedThinking, 0);
  assert.ok(
    uncapped.turns[0].assistantMessages[0].thinking!.length >
      t.assistantMessages[0].thinking!.length,
  );
});

test("digest: signals mode drops transcripts, keeps flags and signatures", () => {
  const s = computeSessionDigest(demo, { mode: "signals" });
  const t = s.turns[0];
  assert.equal(t.prompt, undefined);
  assert.equal(t.assistantMessages.length, 0);
  assert.equal(t.flags.firstTrySuccess, true);
  assert.equal(t.flags.hadAnswer, true, "answer flags survive signals prune");
  assert.equal(t.flags.closedWithAnswer, true, "closure flags survive signals prune");
  assert.equal(t.toolCalls[0].name, "read_file");
  assert.equal(t.toolCalls[0].args, undefined);
  assert.equal(t.toolCalls[0].result!.ok, true);
  assert.ok(s.signatures, "signatures present in signals mode");
  assert.equal(s.meta.thinkingChars, digest.meta.thinkingChars, "meta reflects the full branch");
});

/** Minimal assistant-flag matrix: hadAnswer / closedWithAnswer edge cases. */
function turnFlags(
  assistants: {
    id: string;
    text?: string;
    stopReason?: string;
    toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
  }[],
) {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "u1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "user",
      text: "do the thing",
    },
  ];
  let parent = "u1";
  for (const a of assistants) {
    entries.push({
      id: a.id,
      parentId: parent,
      timestamp: "2025-01-01T10:00:01Z",
      kind: "message",
      role: "assistant",
      model: "m",
      text: a.text ?? "",
      stopReason: a.stopReason,
      toolCalls: a.toolCalls,
    });
    parent = a.id;
  }
  return computeSessionDigest(makeSession(entries as ParsedEntry[])).turns[0].flags;
}

test("digest: closedWithAnswer false when last stop is tool_use / toolUse", () => {
  const snake = turnFlags([
    { id: "a1", text: "working", stopReason: "tool_use", toolCalls: [{ id: "c1", name: "bash", arguments: { command: "ls" } }] },
  ]);
  assert.equal(snake.hadAnswer, true);
  assert.equal(snake.closedWithAnswer, false);

  const camel = turnFlags([{ id: "a1", text: "working", stopReason: "toolUse" }]);
  assert.equal(camel.hadAnswer, true);
  assert.equal(camel.closedWithAnswer, false);
});

test("digest: closedWithAnswer false when stopReason missing but last assistant opened tools", () => {
  const f = turnFlags([
    {
      id: "a1",
      text: "working",
      toolCalls: [{ id: "c1", name: "bash", arguments: { command: "ls" } }],
    },
  ]);
  assert.equal(f.hadAnswer, true);
  assert.equal(f.closedWithAnswer, false, "missing stop + tools is not a clean close");
});

test("digest: closedWithAnswer true when stopReason missing and no tools", () => {
  const f = turnFlags([{ id: "a1", text: "done" }]);
  assert.equal(f.hadAnswer, true);
  assert.equal(f.closedWithAnswer, true, "legacy rows without stopReason still close cleanly");
});

test("digest: empty answer is not hadAnswer / closedWithAnswer even on stop", () => {
  const f = turnFlags([{ id: "a1", text: "", stopReason: "stop" }]);
  assert.equal(f.hadAnswer, false);
  assert.equal(f.closedWithAnswer, false);
});

test("digest: error stop and max_tokens do not closedWithAnswer", () => {
  const err = turnFlags([{ id: "a1", text: "oops", stopReason: "error" }]);
  assert.equal(err.hadAnswer, true);
  assert.equal(err.hadError, true);
  assert.equal(err.closedWithAnswer, false);

  const cap = turnFlags([{ id: "a1", text: "oops", stopReason: "Error" }]);
  assert.equal(cap.hadError, true, "error stopReason is case-insensitive");
  assert.equal(cap.closedWithAnswer, false);

  const max = turnFlags([{ id: "a1", text: "partial...", stopReason: "max_tokens" }]);
  assert.equal(max.hadAnswer, true);
  assert.equal(max.closedWithAnswer, false);
});

test("digest: end_turn and stop close cleanly; later tool_use reopens", () => {
  const end = turnFlags([{ id: "a1", text: "done", stopReason: "end_turn" }]);
  assert.equal(end.closedWithAnswer, true);

  const reopen = turnFlags([
    { id: "a1", text: "plan", stopReason: "stop" },
    {
      id: "a2",
      text: "still going",
      stopReason: "tool_use",
      toolCalls: [{ id: "c1", name: "bash", arguments: { command: "ls" } }],
    },
  ]);
  assert.equal(reopen.hadAnswer, true);
  assert.equal(reopen.closedWithAnswer, false, "last message is mid tool-use");
});

test("digest: tool-only delivery leaves answer flags false", () => {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "u1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "user",
      text: "edit a.ts",
    },
    {
      id: "a1",
      parentId: "u1",
      timestamp: "2025-01-01T10:00:01Z",
      kind: "message",
      role: "assistant",
      model: "m",
      text: "",
      stopReason: "tool_use",
      toolCalls: [{ id: "c1", name: "edit_file", arguments: { path: "a.ts" } }],
    },
    {
      id: "r1",
      parentId: "a1",
      timestamp: "2025-01-01T10:00:02Z",
      kind: "message",
      role: "toolResult",
      toolCallId: "c1",
      toolName: "edit_file",
      text: "ok",
    },
    {
      id: "a2",
      parentId: "r1",
      timestamp: "2025-01-01T10:00:03Z",
      kind: "message",
      role: "assistant",
      model: "m",
      text: "",
      stopReason: "stop",
    },
  ];
  const f = computeSessionDigest(makeSession(entries as ParsedEntry[])).turns[0].flags;
  assert.equal(f.hadAnswer, false);
  assert.equal(f.closedWithAnswer, false);
  assert.equal(f.editedFiles, 1);
  assert.equal(f.firstTrySuccess, true);
});

test("digest: interactive bash-only turn has no answer flags", () => {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "b1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "bashExecution",
      command: "ls -la",
      output: "src",
      exitCode: 0,
    },
  ];
  const f = computeSessionDigest(makeSession(entries as ParsedEntry[])).turns[0].flags;
  assert.equal(f.hadAnswer, false);
  assert.equal(f.closedWithAnswer, false);
  assert.equal(f.toolCalls, 1);
});

test("digest: thinking mode drops tool args and output excerpts", () => {
  const s = computeSessionDigest(demo, { mode: "thinking" });
  const t = s.turns[0];
  assert.ok(t.assistantMessages[0].thinking, "thinking kept");
  assert.ok(t.assistantMessages[0].answer, "answer kept");
  assert.equal(t.toolCalls[0].args, undefined);
  assert.equal(t.toolCalls[0].result!.excerpt, "");
  assert.ok(s.signatures);
});

test("digest: agent-only sessions produce one prompt-less turn", () => {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "a1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "assistant",
      model: "m",
      thinking: "Run the test suite to check nothing broke.",
      text: "Running tests.",
      toolCalls: [{ id: "t1", name: "bash", arguments: { command: "npm test" } }],
    },
    {
      id: "a2",
      parentId: "a1",
      timestamp: "2025-01-01T10:00:01Z",
      kind: "message",
      role: "toolResult",
      toolCallId: "t1",
      toolName: "bash",
      text: "3 passing",
    },
  ];
  const s = computeSessionDigest(makeSession(entries as ParsedEntry[]));
  assert.equal(s.turns.length, 1);
  assert.equal(s.turns[0].prompt, undefined);
  assert.equal(s.turns[0].flags.verificationMoves, 1, "npm test is a verification move");
  assert.equal(s.turns[0].flags.firstTrySuccess, true);
});

test("digest: bash tool calls resolve through their bashExecution twin", () => {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "b1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "assistant",
      model: "m",
      thinking: "Check the build.",
      text: "Building.",
      toolCalls: [{ id: "t1", name: "bash", arguments: { command: "npm run build" } }],
    },
    {
      id: "b2",
      parentId: "b1",
      timestamp: "2025-01-01T10:00:01Z",
      kind: "message",
      role: "toolResult",
      toolCallId: "t1",
      toolName: "bash",
      isError: true,
      text: "FAILED",
    },
    {
      id: "b3",
      parentId: "b2",
      timestamp: "2025-01-01T10:00:02Z",
      kind: "message",
      role: "bashExecution",
      command: "npm run build",
      output: "× Failed to compile",
      exitCode: 1,
    },
    {
      id: "b4",
      parentId: "b3",
      timestamp: "2025-01-01T10:00:03Z",
      kind: "message",
      role: "bashExecution",
      command: "npm run build",
      output: "✓ compiled",
      exitCode: 0,
    },
  ];
  const s = computeSessionDigest(makeSession(entries as ParsedEntry[]));
  const calls = s.turns[0].toolCalls;
  assert.equal(calls.length, 1, "bashExecution twin is authoritative — one record");
  assert.equal(calls[0].result!.exitCode, 0, "the last twin wins");
  assert.equal(calls[0].result!.ok, true);
  assert.equal(calls[0].result!.entryId, "b4");
  assert.equal(calls[0].result!.excerpt, "✓ compiled");
  assert.equal(s.turns[0].flags.verificationMoves, 1);
});

test("digest: interactive bash runs appear as tool calls without a model call", () => {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "c1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "bashExecution",
      command: "ls -la",
      output: "src  test  package.json",
      exitCode: 0,
    },
  ];
  const s = computeSessionDigest(makeSession(entries as ParsedEntry[]));
  const calls = s.turns[0].toolCalls;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "bash");
  assert.equal(calls[0].id, "");
  assert.equal(calls[0].interactive, true);
  assert.equal(calls[0].result!.ok, true);
});

test("digest: redo and recovery flags are per-turn", () => {
  const entries: Omit<ParsedEntry, "depth" | "onMain">[] = [
    {
      id: "d1",
      parentId: null,
      timestamp: "2025-01-01T10:00:00Z",
      kind: "message",
      role: "assistant",
      model: "m",
      text: "Reading the file.",
      toolCalls: [{ id: "t1", name: "read_file", arguments: { path: "a.ts" } }],
    },
    {
      id: "d2",
      parentId: "d1",
      timestamp: "2025-01-01T10:00:01Z",
      kind: "message",
      role: "toolResult",
      toolCallId: "t1",
      toolName: "read_file",
      isError: true,
      text: "ENOENT",
    },
    {
      id: "d3",
      parentId: "d2",
      timestamp: "2025-01-01T10:00:02Z",
      kind: "message",
      role: "assistant",
      model: "m",
      text: "Trying the other path.",
      toolCalls: [{ id: "t2", name: "read_file", arguments: { path: "a.ts" } }],
    },
    {
      id: "d4",
      parentId: "d3",
      timestamp: "2025-01-01T10:00:03Z",
      kind: "message",
      role: "toolResult",
      toolCallId: "t2",
      toolName: "read_file",
      text: "contents",
    },
  ];
  const s = computeSessionDigest(makeSession(entries as ParsedEntry[]));
  const calls = s.turns[0].toolCalls;
  assert.equal(calls.length, 2);
  assert.equal(calls[0].redo, 0);
  assert.equal(calls[1].redo, 1, "identical tool+args repeated within the turn");
  assert.equal(calls[1].redoHadFailure, true);
  const f = s.turns[0].flags;
  assert.equal(f.redos, 1);
  assert.equal(f.recoveries, 1, "failed then succeeded");
  assert.equal(f.failedCalls, 1);
  assert.equal(f.firstTrySuccess, false, "the first call failed");
  assert.equal(f.editedFiles, 0);
});
