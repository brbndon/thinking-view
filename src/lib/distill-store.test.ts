import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Must be set before the store module is imported: DISTILLS_DIR is read at
// module load time.
process.env.DISTILLS_DIR = mkdtempSync(join(tmpdir(), "tv-distill-store-"));
const DIR = process.env.DISTILLS_DIR;

const {
  deleteDistill,
  getDistill,
  isValidDistillId,
  listDistills,
  saveDistill,
} = await import("./distill-store.ts");

const base = {
  sessionId: "enc-id",
  relPath: "proj/x.jsonl",
  title: "Fix login",
  cwd: "/work/app",
  variant: "Win distillation",
  text: "Move e2 was key.",
};

test("distill store: save, list (newest first), get round-trip", () => {
  const a = saveDistill({ ...base, id: "aaa1", createdAt: "2025-01-01T00:00:00Z" });
  const b = saveDistill({ ...base, id: "bbb2", createdAt: "2025-01-02T00:00:00Z", model: "claude" });
  assert.equal(a.id, "aaa1");
  assert.equal(b.model, "claude");
  assert.ok(existsSync(join(DIR, "aaa1.json")), "file written");

  const list = listDistills();
  assert.deepEqual(list.map((d) => d.id), ["bbb2", "aaa1"], "newest first");

  const got = getDistill("aaa1");
  assert.equal(got?.text, "Move e2 was key.");
  assert.equal(got?.cwd, "/work/app");
});

test("distill store: generated ids are valid and unique", () => {
  const a = saveDistill(base);
  const b = saveDistill(base);
  assert.notEqual(a.id, b.id);
  assert.ok(isValidDistillId(a.id));
  assert.ok(isValidDistillId(b.id));
});

test("distill store: invalid ids are rejected everywhere", () => {
  assert.equal(isValidDistillId("../evil"), false);
  assert.equal(isValidDistillId("a/b"), false);
  assert.equal(isValidDistillId(""), false);
  assert.equal(isValidDistillId("x".repeat(65)), false);
  assert.equal(getDistill("../evil"), null);
  assert.equal(deleteDistill("../evil"), false);
  // a custom bad id is replaced by a generated one
  const d = saveDistill({ ...base, id: "../evil" });
  assert.ok(isValidDistillId(d.id));
});

test("distill store: corrupt files are skipped and deletion works", () => {
  writeFileSync(join(DIR, "zzz9.json"), "not json{", "utf8");
  assert.equal(getDistill("zzz9"), null);
  assert.ok(!listDistills().some((d) => d.id === "zzz9"), "corrupt file skipped");

  assert.equal(deleteDistill("bbb2"), true);
  assert.equal(getDistill("bbb2"), null);
  assert.equal(deleteDistill("bbb2"), false, "second delete misses");
  assert.equal(readdirSync(DIR).includes("bbb2.json"), false);
});
