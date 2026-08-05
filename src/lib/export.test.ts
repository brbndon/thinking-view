import test from "node:test";
import assert from "node:assert/strict";
import { buildSessionMarkdown, slugify } from "./export.ts";
import { buildDemoSession } from "./demo.ts";
import { computeTree } from "./tree.ts";
import type { ParsedEntry } from "./sessions.ts";

const demo = buildDemoSession();

test("export: full transcript includes prompts, reasoning, answers, tools, markers", () => {
  const md = buildSessionMarkdown(demo, { all: true, thinkingOnly: false });
  assert.match(md, /^# Add a dark mode toggle/m);
  assert.match(md, /## 1\. Prompt/);
  assert.match(md, /### Reasoning/);
  assert.match(md, /### Answer/);
  assert.match(md, /### Tools/);
  assert.match(md, /`edit_file`/);
  assert.match(md, /Context compacted/);
  assert.match(md, /Branch left behind/);
  assert.match(md, /Unescaped character/); // abandoned branch included with all=true
});

test("export: main branch omits abandoned branch content and says so", () => {
  const md = buildSessionMarkdown(demo, { all: false, thinkingOnly: false });
  assert.ok(!md.includes("Unescaped character"));
  assert.match(md, /Main branch only/);
});

test("export: thinking trace = reasoning + prompt context, no answers or tools", () => {
  const md = buildSessionMarkdown(demo, { all: true, thinkingOnly: true });
  assert.match(md, /Thinking trace/);
  assert.match(md, /## 1\. Reasoning/);
  assert.match(md, /> Prompt:/);
  assert.ok(!md.includes("### Answer"));
  assert.ok(!md.includes("### Tools"));
  assert.ok(!md.includes("exit 1"));
  assert.equal(md.match(/^## \d+\. Reasoning/gm)?.length ?? 0, 5);
  assert.match(md, /Model switched/);
});

test("export: empty view yields a note, not an empty file", () => {
  const empty = { ...demo, entries: [] };
  const md = buildSessionMarkdown(empty, { all: false, thinkingOnly: false });
  assert.match(md, /Nothing to export in this view/);
});

test("slugify: filename-safe", () => {
  assert.equal(slugify("Add a dark mode toggle!"), "add-a-dark-mode-toggle");
  assert.equal(slugify("..."), "session");
});

test("export: fence length escalates so content cannot close it", () => {
  const s = { ...buildDemoSession() };
  const e2 = s.entries.find((x) => x.id === "e2")!;
  e2.thinking = "before\n```\na\n```\nafter";
  const md = buildSessionMarkdown(s, { all: true, thinkingOnly: true });
  assert.match(md, /````\nbefore\n```/); // opening fence grew to 4 ticks
  assert.match(md, /after\n````/); // closing fence matches
  assert.ok(!md.includes("\n```\nbefore"), "plain 3-tick fence no longer used");
});

test("export: tool output with backticks stays inside its fence", () => {
  const s = { ...buildDemoSession() };
  const e3 = s.entries.find((x) => x.id === "e3")!;
  e3.text = "```\nls\n```";
  const md = buildSessionMarkdown(s, { all: true, thinkingOnly: false });
  assert.match(md, /````\n```\nls\n```\n````/);
});

/** A session where an abandoned branch carries its own user prompt. */
function pairingSession() {
  const base = buildDemoSession();
  const t = (i: number) => `2026-01-01T00:00:0${i}Z`;
  const mk = (
    id: string,
    parentId: string | null,
    role: "user" | "assistant",
    text: string | undefined,
    thinking: string | undefined,
    ts: number,
  ): Omit<ParsedEntry, "depth" | "onMain"> => ({
    id,
    parentId,
    timestamp: t(ts),
    kind: "message",
    role,
    ...(text ? { text } : {}),
    ...(thinking ? { thinking } : {}),
    model: role === "assistant" ? "m-1" : undefined,
  });
  const entries = [
    mk("m1", null, "user", "main question", undefined, 1),
    mk("a1", "m1", "assistant", undefined, "alpha thinking", 2),
    mk("b1", "a1", "user", "branch question", undefined, 3),
    mk("b2", "b1", "assistant", undefined, "beta thinking", 4),
    mk("a2", "a1", "assistant", undefined, "gamma thinking", 5),
  ] as ParsedEntry[];
  return { ...base, entries: computeTree(entries) };
}

test("export: thinking trace pairs each block with its own branch's prompt", () => {
  const md = buildSessionMarkdown(pairingSession(), { all: true, thinkingOnly: true });
  assert.equal(md.match(/> main question/g)?.length ?? 0, 2, "a1 and a2 pair with the main prompt");
  assert.equal(md.match(/> branch question/g)?.length ?? 0, 1, "only b2 pairs with the branch prompt");
});

test("export: main-branch view never pairs a block with an abandoned prompt", () => {
  const md = buildSessionMarkdown(pairingSession(), { all: false, thinkingOnly: true });
  assert.ok(!md.includes("branch question"));
  assert.equal(md.match(/^## \d+\. Reasoning/gm)?.length ?? 0, 2, "a1 and a2 only");
});

test("export: header sanitizes newlines out of the title", () => {
  const s = { ...buildDemoSession(), name: "Line one\n# sneaky heading" };
  const md = buildSessionMarkdown(s, { all: true, thinkingOnly: false });
  assert.ok(!md.includes("\n# sneaky heading"), "no injected heading line");
  assert.match(md, /^# Line one # sneaky heading/m);
});
