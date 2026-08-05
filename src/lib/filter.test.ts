import test from "node:test";
import assert from "node:assert/strict";
import {
  filterEntries,
  truncateText,
  entryAnchorId,
} from "./filter.ts";
import { buildDemoSession } from "./demo.ts";

const demo = buildDemoSession();

test("filterEntries: main branch excludes abandoned entries, all includes them", () => {
  const main = filterEntries(demo.entries, { all: false, thinkingOnly: false });
  assert.ok(main.length > 0);
  assert.ok(main.every((e) => e.onMain));
  assert.ok(!main.some((e) => e.id === "b1"));
  const all = filterEntries(demo.entries, { all: true, thinkingOnly: false });
  assert.ok(all.some((e) => e.id === "b1"));
});

test("filterEntries: thinking-only keeps reasoning + model markers only", () => {
  const v = filterEntries(demo.entries, { all: true, thinkingOnly: true });
  assert.ok(v.length > 0);
  for (const e of v) {
    if (e.kind === "message") {
      assert.equal(e.role, "assistant");
      assert.ok(e.thinking, "assistant entry must carry thinking");
    } else {
      assert.ok(
        e.kind === "model_change" || e.kind === "thinking_level_change",
      );
    }
  }
  assert.equal(v.filter((e) => e.thinking).length, 5);
});

test("filterEntries: demo fixture has a block over the truncation cap", () => {
  const caps = demo.entries.filter((e) => e.thinking && e.thinking.length > 6_000);
  assert.ok(caps.length >= 1, "demo should exercise the truncation UI");
});

test("filterEntries: demo leaf e11 is on the main branch", () => {
  const byId = new Map(demo.entries.map((e) => [e.id, e]));
  assert.equal(byId.get("e11")?.onMain, true, "the final entry must be the leaf");
  assert.equal(byId.get("e10")?.onMain, true);
  assert.equal(byId.get("b3")?.onMain, false, "abandoned branch stays off main");
});

test("truncateText: leaves short text alone, cuts long text with ellipsis", () => {
  assert.equal(truncateText("short", 100), "short");
  const long = "x".repeat(100);
  assert.equal(truncateText(long, 10), "x".repeat(10) + "\n…");
});

test("truncateText: exact boundary is untouched, one over is cut", () => {
  const s = "x".repeat(6_000);
  assert.equal(truncateText(s, 6_000), s);
  assert.equal(truncateText(s + "y", 6_000), s + "\n…");
});

test("truncateText: never splits a surrogate pair", () => {
  const s = "a".repeat(5_999) + "😀"; // 6001 code units; the emoji straddles the cut
  const out = truncateText(s, 6_000);
  assert.equal(out, "a".repeat(5_999) + "\n…");
  assert.ok(!/[\uD800-\uDFFF]/.test(out), "no lone surrogates in the result");
});

test("entryAnchorId: url/id-safe", () => {
  assert.equal(entryAnchorId("abc_123"), "tv-entry-abc_123");
  assert.equal(entryAnchorId("a/b c"), "tv-entry-abc");
});
