import test from "node:test";
import assert from "node:assert/strict";
import { computeDivergences } from "./divergence.ts";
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

test("divergences: maps abandoned branches with fork, size, and resolution state", () => {
  const entries: ParsedEntry[] = [
    entry({ id: "a", kind: "message", role: "user", text: "do the thing" }),
    entry({ id: "b", parentId: "a", kind: "message", role: "assistant", thinking: "Main plan\nmore" }),
    entry({
      id: "b1",
      parentId: "b",
      kind: "message",
      role: "assistant",
      onMain: false,
      thinking: "Alternative idea\nmore",
      toolCalls: [{ id: "t1", name: "read_file", arguments: { path: "x" } }],
    }),
    entry({ id: "b1a", parentId: "b1", kind: "message", role: "toolResult", onMain: false, toolName: "bash", text: "failed" }),
    entry({ id: "c", parentId: "b", kind: "message", role: "assistant", text: "next" }),
    entry({
      id: "c1",
      parentId: "c",
      kind: "message",
      role: "assistant",
      onMain: false,
      text: "detour",
      toolCalls: [{ id: "t2", name: "bash", arguments: { command: "npm i" } }],
    }),
    entry({ id: "s", parentId: "c", kind: "branch_summary", fromId: "c1", summary: "dropped" }),
    entry({ id: "si", parentId: "c", kind: "session_info", onMain: false, name: "renamed" }),
  ];
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 2);
  const [b1, c1] = divs;
  assert.equal(b1.rootId, "b1");
  assert.equal(b1.forkId, "b");
  assert.equal(b1.entries, 2);
  assert.equal(b1.hasSummary, false);
  assert.equal(b1.firstThinking, "Alternative idea");
  assert.deepEqual(b1.toolNames, ["read_file"]);
  assert.equal(c1.rootId, "c1");
  assert.equal(c1.forkId, "c");
  assert.equal(c1.hasSummary, true);
  assert.deepEqual(c1.toolNames, ["bash"]);
  // marker-only subtrees (session_info) are not branches
  assert.ok(!divs.some((d) => d.rootId === "si"));
});

test("divergences: chars counts text, thinking, and output", () => {
  const entries: ParsedEntry[] = [
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({ id: "x1", parentId: "a", kind: "message", role: "assistant", onMain: false, text: "12345", thinking: "abc" }),
    entry({ id: "x2", parentId: "x1", kind: "message", role: "bashExecution", onMain: false, output: "op" }),
  ];
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].chars, 5 + 3 + 2);
  assert.equal(divs[0].entries, 2);
});

test("divergences: branch_summary parented inside the branch counts as resolved", () => {
  const entries: ParsedEntry[] = [
    entry({ id: "a", kind: "message", role: "user", text: "hi" }),
    entry({ id: "x1", parentId: "a", kind: "message", role: "assistant", onMain: false, text: "try" }),
    entry({ id: "xs", parentId: "x1", kind: "branch_summary", onMain: false, summary: "closed" }),
  ];
  const divs = computeDivergences(entries);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].hasSummary, true);
});

test("divergences: empty input yields no divergences", () => {
  assert.deepEqual(computeDivergences([]), []);
});
