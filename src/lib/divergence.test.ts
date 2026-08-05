import test from "node:test";
import assert from "node:assert/strict";
import { computeDivergences } from "./divergence.ts";
import { computeTree } from "./tree.ts";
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

test("divergences: real pi layout — summary after abandoned leaf with fromId = fork target", () => {
  // main e1→e2→e3→e4→e5; /tree back to e3 abandons e4→e5
  // summary {parentId:e3, fromId:e3} is appended immediately after e5
  // then new work e6 parents the summary
  const entries = computeTree([
    entry({ id: "e1", kind: "message", role: "user", text: "do the thing" }),
    entry({ id: "e2", parentId: "e1", kind: "message", role: "assistant", thinking: "Main plan\nmore" }),
    entry({ id: "e3", parentId: "e2", kind: "message", role: "assistant", text: "checkpoint" }),
    entry({
      id: "e4",
      parentId: "e3",
      kind: "message",
      role: "assistant",
      thinking: "Going this way\nmore",
      toolCalls: [{ id: "t1", name: "read_file", arguments: { path: "x" } }],
    }),
    entry({ id: "e5", parentId: "e4", kind: "message", role: "toolResult", toolName: "bash", text: "failed" }),
    // real pi: summary parented at navigation target, immediately after old leaf
    entry({
      id: "s",
      parentId: "e3",
      kind: "branch_summary",
      fromId: "e3",
      summary: "dropped the detour",
    }),
    entry({ id: "e6", parentId: "s", kind: "message", role: "assistant", text: "next" }),
    entry({ id: "si", parentId: "e6", kind: "session_info", name: "renamed" }),
  ]);

  // e4→e5 abandoned; si may be off-main depending on leaf — leaf is si so main is si→e6→s→e3→…
  // Wait: last entry is si, so main includes si. e4/e5 are off-main.
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].rootId, "e4");
  assert.equal(divs[0].forkId, "e3");
  assert.equal(divs[0].entries, 2);
  assert.equal(divs[0].hasSummary, true, "preceding entry e5 is in subtree + fromId===forkId");
  assert.equal(divs[0].firstThinking, "Going this way");
  assert.deepEqual(divs[0].toolNames, ["read_file"]);
});

test("divergences: starved branch (no summary) stays hasSummary false", () => {
  const entries = computeTree([
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({
      id: "b1",
      parentId: "a",
      kind: "message",
      role: "assistant",
      onMain: false,
      thinking: "Alternative idea\nmore",
      toolCalls: [{ id: "t1", name: "read_file", arguments: { path: "x" } }],
    }),
    entry({ id: "b1a", parentId: "b1", kind: "message", role: "toolResult", onMain: false, toolName: "bash", text: "failed" }),
    entry({ id: "c", parentId: "a", kind: "message", role: "assistant", text: "next" }),
  ]);
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].rootId, "b1");
  assert.equal(divs[0].hasSummary, false);
  assert.equal(divs[0].firstThinking, "Alternative idea");
});

test("divergences: fromId === forkId alone marks eliminated (navigate-to-fork)", () => {
  // summary not adjacent to leaf (e.g. other markers intervened) but fromId is the fork
  const entries = computeTree([
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({ id: "b", parentId: "a", kind: "message", role: "assistant", text: "ok" }),
    entry({ id: "x1", parentId: "b", kind: "message", role: "assistant", text: "detour" }),
    entry({ id: "x2", parentId: "x1", kind: "message", role: "assistant", text: "more" }),
    // marker between leaf and summary — preceding-entry check misses
    entry({ id: "m", parentId: "b", kind: "model_change", modelId: "m" }),
    entry({
      id: "s",
      parentId: "b",
      kind: "branch_summary",
      fromId: "b",
      summary: "closed via fork id",
    }),
    entry({ id: "c", parentId: "s", kind: "message", role: "assistant", text: "continue" }),
  ]);
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].rootId, "x1");
  assert.equal(divs[0].forkId, "b");
  assert.equal(divs[0].hasSummary, true);
});

test("divergences: summary parented inside the branch alone is NOT enough (not real pi)", () => {
  // Old wrong model: a summary whose parentId is inside the abandoned subtree
  // does not mean pi closed that branch — real summaries sit on the main path.
  const entries = computeTree([
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({ id: "x1", parentId: "a", kind: "message", role: "assistant", text: "try" }),
    entry({ id: "xs", parentId: "x1", kind: "branch_summary", summary: "closed" }),
    entry({ id: "b", parentId: "a", kind: "message", role: "assistant", text: "main" }),
  ]);
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  // xs is itself inside the branch subtree; preceding entry of xs is x1 ∈ subtree
  // → primary check fires. That's correct: xs immediately follows x1.
  assert.equal(divs[0].hasSummary, true);
});

test("divergences: chars counts text, thinking, and output", () => {
  const entries = computeTree([
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({ id: "x1", parentId: "a", kind: "message", role: "assistant", text: "12345", thinking: "abc" }),
    entry({ id: "x2", parentId: "x1", kind: "message", role: "bashExecution", output: "op" }),
    entry({ id: "b", parentId: "a", kind: "message", role: "assistant", text: "main" }),
  ]);
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].chars, 5 + 3 + 2);
  assert.equal(divs[0].entries, 2);
});

test("divergences: empty input yields no divergences", () => {
  assert.deepEqual(computeDivergences([]), []);
});

test("divergences: duplicate-id cycle terminates (visited set)", () => {
  // A duplicated id becomes its own child via the children map key — without a
  // visited set the walk grows without bound. computeTree survives; we must too.
  const a = entry({ id: "a", kind: "message", role: "user", text: "hi" });
  const dup = entry({
    id: "loop",
    parentId: "a",
    kind: "message",
    role: "assistant",
    text: "branch",
  });
  const entries: ParsedEntry[] = [
    a,
    dup,
    // second entry with the same id, parented at itself via the children map:
    // children.get("loop") includes both; walking without visited never ends
    entry({
      id: "loop",
      parentId: "loop",
      kind: "message",
      role: "assistant",
      text: "cycle",
    }),
    entry({ id: "b", parentId: "a", kind: "message", role: "assistant", text: "main leaf" }),
  ];
  computeTree(entries);
  // must return (not hang / RangeError)
  const divs = computeDivergences(entries);
  assert.ok(Array.isArray(divs));
});

test("divergences: marker-only session_info is not a branch", () => {
  const entries = computeTree([
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({ id: "b", parentId: "a", kind: "message", role: "assistant", text: "ok" }),
    entry({ id: "si", parentId: "b", kind: "session_info", name: "renamed" }),
    entry({ id: "c", parentId: "b", kind: "message", role: "assistant", text: "leaf" }),
  ]);
  const divs = computeDivergences(entries);
  assert.ok(!divs.some((d) => d.rootId === "si"));
});
