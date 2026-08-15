import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Must be set before the module is imported: SESSION_DIR is read at load time.
process.env.PI_SESSIONS_DIR = mkdtempSync(join(tmpdir(), "thinking-view-test-"));
// Fast watcher poll so the watcher tests don't wait on the production 1500ms
// cadence (createSessionWatcher reads this at call time).
process.env.PI_WATCH_POLL_MS = "50";
const DIR = process.env.PI_SESSIONS_DIR;
const REL = "sub/session.jsonl";
const FILE = join(DIR, REL);

const { readEntries, listSessions, getSession, createSessionWatcher, freezeSessionAt } =
  await import("./sessions.ts");
const { computeDivergences } = await import("./divergence.ts");
const { encodeSessionId, decodeSessionId } = await import("./ids.ts");
const { buildDemoSession } = await import("./demo.ts");
const { demoSessionJsonl } = await import("./sample.ts");

const hdr = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "session",
    version: 3,
    id: "sess-1",
    timestamp: "2026-01-01T00:00:00.000Z",
    cwd: "/tmp",
    ...extra,
  });
const entry = (o: unknown) => JSON.stringify(o);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function writeAllKindsFixture() {
  mkdirSync(join(DIR, "sub"), { recursive: true });
  writeFileSync(
    FILE,
    [
      hdr(),
      entry({ type: "model_change", id: "m0000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", provider: "acme", modelId: "m-1" }),
      entry({ type: "thinking_level_change", id: "t0000001", parentId: "m0000001", timestamp: "2026-01-01T00:00:02.000Z", thinkingLevel: "high" }),
      entry({ type: "message", id: "u0000001", parentId: "t0000001", timestamp: "2026-01-01T00:00:03.000Z", message: { role: "user", content: "hello" } }),
      entry({ type: "message", id: "a0000001", parentId: "u0000001", timestamp: "2026-01-01T00:00:04.000Z", message: { role: "assistant", content: [
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: "hi" },
        { type: "toolCall", id: "call_1", name: "bash", arguments: { cmd: "ls" } },
      ], provider: "acme", model: "m-1", usage: { input: 10, output: 5, cacheRead: 1, cacheWrite: 0, totalTokens: 16, cost: { input: 1, output: 1, cacheRead: 1, cacheWrite: 0, total: 3 } }, stopReason: "toolUse" } }),
      entry({ type: "message", id: "r0000001", parentId: "a0000001", timestamp: "2026-01-01T00:00:05.000Z", message: { role: "toolResult", toolCallId: "call_1", toolName: "bash", content: [{ type: "text", text: "out" }], isError: false, usage: { input: 2, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2 } } } }),
      entry({ type: "message", id: "b0000001", parentId: "r0000001", timestamp: "2026-01-01T00:00:06.000Z", message: { role: "bashExecution", command: "ls", output: "x", exitCode: 1, truncated: false, cancelled: false } }),
      entry({ type: "compaction", id: "c0000001", parentId: "b0000001", timestamp: "2026-01-01T00:00:07.000Z", summary: "folded", tokensBefore: 100, usage: { input: 50, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 70, cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2 } } }),
      entry({ type: "branch_summary", id: "s0000001", parentId: "c0000001", timestamp: "2026-01-01T00:00:08.000Z", summary: "left branch", fromId: "u0000001", usage: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 10, cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2 } } }),
      entry({ type: "custom_message", id: "x0000001", parentId: "s0000001", timestamp: "2026-01-01T00:00:09.000Z", customType: "hook", content: "injected", display: true }),
      entry({ type: "custom", id: "y0000001", parentId: "x0000001", timestamp: "2026-01-01T00:00:10.000Z", customType: "ext", data: { n: 1 } }),
      entry({ type: "label", id: "l0000001", parentId: "y0000001", timestamp: "2026-01-01T00:00:11.000Z", targetId: "u0000001", label: "checkpoint" }),
      entry({ type: "session_info", id: "n0000001", parentId: "l0000001", timestamp: "2026-01-01T00:00:12.000Z", name: "My session" }),
    ].join("\n") + "\n",
  );
}

test("parser: header excluded, all entry kinds parsed", () => {
  writeAllKindsFixture();

  const es = readEntries(FILE);
  assert.equal(es.length, 12, "header excluded, all 12 entries parsed");
  const kinds = new Set(es.map((e) => e.kind));
  const expectedKinds = ["message", "model_change", "thinking_level_change", "compaction", "branch_summary", "custom", "custom_message", "label", "session_info"] as const;
  for (const k of expectedKinds) {
    assert.ok(kinds.has(k), `kind ${k} present`);
  }
  const asst = es.find((e) => e.id === "a0000001")!;
  assert.equal(asst.thinking, "hmm");
  assert.equal(asst.text, "hi");
  assert.equal(asst.toolCalls?.[0].name, "bash");
  assert.equal(asst.stopReason, "toolUse");
  assert.equal(asst.usage?.cost?.total, 3);
  const bash = es.find((e) => e.id === "b0000001")!;
  assert.equal(bash.command, "ls");
  assert.equal(bash.exitCode, 1);
  const comp = es.find((e) => e.id === "c0000001")!;
  assert.equal(comp.tokensBefore, 100);
  assert.equal(comp.usage?.totalTokens, 70);
  const br = es.find((e) => e.id === "s0000001")!;
  assert.equal(br.usage?.totalTokens, 10);
  const cm = es.find((e) => e.id === "x0000001")!;
  assert.equal(cm.text, "injected");
  assert.equal(cm.customType, "hook");
  assert.equal(cm.display, true);
  const lab = es.find((e) => e.id === "l0000001")!;
  assert.equal(lab.label, "checkpoint");
  assert.equal(lab.targetId, "u0000001");
  const si = es.find((e) => e.id === "n0000001")!;
  assert.equal(si.name, "My session");
  assert.equal(es.find((e) => e.id === "m0000001")!.modelId, "m-1");
  assert.equal(es.find((e) => e.id === "t0000001")!.thinkingLevel, "high");
  // main branch = leaf-to-root chain (computed by parseSession, not readEntries)
  const parsed = getSession(REL)!.entries;
  assert.equal(parsed.find((e) => e.id === "u0000001")!.onMain, true);
  assert.equal(parsed.find((e) => e.id === "n0000001")!.onMain, true);
  assert.equal(parsed.find((e) => e.id === "u0000001")!.depth, 2);
});

test("parser: non-object content blocks do not drop the entry", () => {
  writeFileSync(
    FILE,
    hdr() + "\n" +
      entry({ type: "message", id: "j0000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "assistant", content: [null, 42, { type: "text", text: "ok" }], provider: "acme", model: "m-1" } }) + "\n",
  );
  const es = readEntries(FILE);
  assert.equal(es.length, 1);
  assert.equal(es[0].text, "ok");
});

test("parser: malformed lines skipped, trailing partial line excluded", () => {
  writeFileSync(
    FILE,
    [
      hdr(),
      entry({ type: "message", id: "ok000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "a" } }),
      "{ this is not json",
      entry({ type: "message", id: "partial01", parentId: "ok000001", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "user", content: "partial" } }),
    ].join("\n"), // no trailing newline: the last line must be excluded
  );
  const es = readEntries(FILE);
  assert.deepEqual(es.map((e) => e.id), ["ok000001"]);
});

test("parser: entries without an id are skipped", () => {
  writeFileSync(
    FILE,
    [
      hdr(),
      entry({ type: "message", id: "ok2", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "a" } }),
      entry({ type: "message", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "user", content: "no id" } }),
    ].join("\n") + "\n",
  );
  const es = readEntries(FILE);
  assert.deepEqual(es.map((e) => e.id), ["ok2"]);
});

test("stats: tokens/cost include compaction and branch_summary usage", () => {
  writeAllKindsFixture();
  const s = getSession(REL)!;
  assert.equal(s.messageCount, 4); // user, assistant, toolResult, bashExecution
  assert.equal(s.thinkingChars, 3);
  assert.equal(s.thinkingBlocks, 1);
  // assistant (10+1 in, 5 out, cost 3) + toolResult (2 in, 1 out, cost 2)
  // + compaction (50 in, 20 out, cost 2) + branch_summary (5 in, 5 out, cost 2)
  assert.equal(s.tokensIn, 10 + 1 + 2 + 50 + 5);
  assert.equal(s.tokensOut, 5 + 1 + 20 + 5);
  assert.equal(s.cost, 3 + 2 + 2 + 2);
  assert.deepEqual(s.models, ["m-1"]);
  assert.equal(s.name, "My session");
});

test("listSessions: summaries exclude entries, hide 0-byte files, flag live only in the window", async () => {
  writeFileSync(join(DIR, "sub", "empty.jsonl"), "");
  const all = await listSessions();
  const s = all.find((x) => x.relPath === REL)!;
  assert.ok(s);
  assert.equal((s as unknown as { entries?: unknown }).entries, undefined);
  assert.ok(!all.some((x) => x.relPath.endsWith("empty.jsonl")), "0-byte session hidden");
  assert.equal(s.isLive, false, "old timestamps are not live");
});

test("security: traversal and symlink escape rejected", () => {
  assert.equal(getSession("../../etc/passwd"), null);
  assert.equal(getSession("/etc/passwd"), null);
  assert.equal(getSession("..%2F..%2Fetc"), null);
  // symlink pointing outside the tree
  const outside = join(tmpdir(), `tv-outside-${Date.now()}.jsonl`);
  writeFileSync(outside, hdr() + "\n" + entry({ type: "message", id: "zz000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "secret" } }) + "\n");
  const link = join(DIR, "sub", "link.jsonl");
  symlinkSync(outside, link);
  try {
    assert.equal(getSession("sub/link.jsonl"), null, "symlink escape rejected");
  } finally {
    rmSync(outside, { force: true });
  }
});

test("security: relative PI_SESSIONS_DIR resolves and still guards traversal", async () => {
  // SESSION_DIR is read at module load, so this spawns a fresh process with
  // a relative store dir — the way `PI_SESSIONS_DIR=./samples npm run dev`
  // is documented in the README.
  const { execFileSync } = await import("node:child_process");
  const root = mkdtempSync(join(tmpdir(), "tv-relstore-"));
  mkdirSync(join(root, "rel", "sub"), { recursive: true });
  writeFileSync(
    join(root, "rel", "sub", "s.jsonl"),
    hdr() + "\n" + entry({ type: "message", id: "r0000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "ok" } }) + "\n",
  );
  const script = `
    const { getSession } = await import(${JSON.stringify(new URL("./sessions.ts", import.meta.url).href)});
    const ok = getSession("sub/s.jsonl");
    if (!ok || ok.entries.length !== 1) throw new Error("relative store: " + JSON.stringify(ok));
    if (getSession("../s.jsonl") !== null) throw new Error("traversal leaked");
    console.log("REL-STORE-OK");
  `;
  const out = execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
    cwd: root,
    env: { ...process.env, PI_SESSIONS_DIR: "rel" },
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.ok(out.includes("REL-STORE-OK"), out);
});

test("watcher: snapshot, append, split-line, truncation reset, recreate reset, cleanup", async () => {
  const wrel = "sub/w.jsonl";
  const wfile = join(DIR, wrel);
  writeFileSync(
    wfile,
    hdr() + "\n" + entry({ type: "message", id: "w0000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "one" } }) + "\n",
  );
  const events: { reset: boolean; ids: string[] }[] = [];
  const stop = createSessionWatcher(
    wrel,
    (ev) => events.push({ reset: ev.reset, ids: ev.entries.map((e) => e.id) }),
    () => {},
  );
  assert.deepEqual(events, [{ reset: true, ids: ["w0000001"] }], "initial snapshot");

  // plain append -> delta
  appendFileSync(wfile, entry({ type: "message", id: "w0000002", parentId: "w0000001", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "user", content: "two" } }) + "\n");
  await sleep(250);
  assert.ok(events.some((e) => !e.reset && e.ids.includes("w0000002")), "append delivered as delta");

  // split-line write -> reassembled, delivered exactly once
  const line3 = entry({ type: "message", id: "w0000003", parentId: "w0000002", timestamp: "2026-01-01T00:00:03.000Z", message: { role: "user", content: "three three three" } });
  appendFileSync(wfile, line3.slice(0, 30));
  await sleep(200);
  appendFileSync(wfile, line3.slice(30) + "\n");
  await sleep(250);
  const deltas3 = events.filter((e) => e.ids.includes("w0000003")).length;
  assert.equal(deltas3, 1, "split line delivered exactly once");

  // truncation + rewrite (shorter) -> authoritative reset, no stale entries
  writeFileSync(wfile, hdr() + "\n" + entry({ type: "message", id: "w9000001", parentId: null, timestamp: "2026-01-01T00:00:09.000Z", message: { role: "user", content: "fresh" } }) + "\n");
  await sleep(250);
  const trunc = events.filter((e) => e.ids.includes("w9000001"));
  assert.equal(trunc.length, 1, "truncation re-read delivered");
  assert.equal(trunc[0]?.reset, true, "truncation must be a reset (snapshot)");
  assert.deepEqual(trunc[0]?.ids, ["w9000001"], "no stale entries in truncation event");

  // in-place rewrite that GROWS the file (same inode, content replaced) -> reset
  writeFileSync(wfile, hdr() + "\n" + entry({ type: "message", id: "w8500001", parentId: null, timestamp: "2026-01-01T00:00:11.000Z", message: { role: "user", content: "X".repeat(3000) } }) + "\n");
  await sleep(250);
  const grow = events.filter((e) => e.ids.includes("w8500001"));
  assert.equal(grow.length, 1, "in-place rewrite delivered");
  assert.equal(grow[0]?.reset, true, "in-place rewrite must be a reset (snapshot)");
  assert.deepEqual(grow[0]?.ids, ["w8500001"], "no head-skip on in-place rewrite");

  // unlink + recreate with a LARGER file -> authoritative reset, no head-skip
  rmSync(wfile);
  await sleep(200);
  writeFileSync(
    wfile,
    hdr() + "\n" +
      entry({ type: "message", id: "w8000001", parentId: null, timestamp: "2026-01-01T00:00:12.000Z", message: { role: "user", content: "Y".repeat(3000) } }) + "\n" +
      entry({ type: "message", id: "w8000002", parentId: "w8000001", timestamp: "2026-01-01T00:00:13.000Z", message: { role: "user", content: "tail" } }) + "\n",
  );
  await sleep(250);
  const rec = events.filter((e) => e.ids.includes("w8000001"));
  assert.equal(rec.length, 1, "recreated file re-read from the top");
  assert.equal(rec[0]?.reset, true, "recreation must be a reset (snapshot)");
  assert.deepEqual(rec[0]?.ids, ["w8000001", "w8000002"], "no head-skip on recreate");

  // no events while the file is untouched
  const idle = events.length;
  await sleep(400);
  assert.equal(events.length, idle, "no events while unchanged");

  // cleanup stops events
  stop();
  const afterStop = events.length;
  appendFileSync(wfile, entry({ type: "message", id: "w7000001", parentId: "w8000002", timestamp: "2026-01-01T00:00:14.000Z", message: { role: "user", content: "ignored" } }) + "\n");
  await sleep(250);
  assert.equal(events.length, afterStop, "no events after cleanup");
});

test("id codec round-trips rel paths incl. unicode; URL-safe; garbage rejected", () => {
  for (const rel of [
    "--Users-alice--/2026-08-05T07-53-31-117Z_019fd0e9-cced-7c0c-9edd-738e59536c38.jsonl",
    "--tmp-日本語-テスト--/s.jsonl",
    "a/b/c.jsonl",
    "x",
  ]) {
    assert.equal(decodeSessionId(encodeSessionId(rel)), rel);
  }
  assert.ok(!/[+/=]/.test(encodeSessionId("--a/b--")), "base64url alphabet only");
  assert.equal(decodeSessionId("!!!"), null);
  assert.equal(decodeSessionId("%zz"), null);
  assert.equal(decodeSessionId(""), "");
});

test("demo fixture: parseSession round-trip reproduces the same stats and tree", () => {
  const demo = buildDemoSession();
  const rel = "demo-roundtrip/sample.jsonl";
  mkdirSync(join(DIR, "demo-roundtrip"), { recursive: true });
  writeFileSync(join(DIR, rel), demoSessionJsonl());
  const rt = getSession(rel);
  assert.ok(rt, "round-trip session parses");
  assert.equal(rt.messageCount, demo.messageCount);
  assert.equal(rt.assistantCount, demo.assistantCount);
  assert.equal(rt.toolCallCount, demo.toolCallCount);
  assert.equal(rt.thinkingBlocks, demo.thinkingBlocks);
  assert.equal(rt.thinkingChars, demo.thinkingChars);
  assert.equal(rt.responseChars, demo.responseChars);
  assert.equal(rt.tokensIn, demo.tokensIn);
  assert.equal(rt.tokensOut, demo.tokensOut);
  assert.equal(rt.cost, demo.cost);
  assert.deepEqual(rt.models, demo.models);
  assert.deepEqual(rt.providers, demo.providers);
  assert.equal(rt.hasBranches, demo.hasBranches);
  assert.equal(rt.name, demo.name);
  assert.deepEqual(rt.signatures, demo.signatures, "signatures survive the JSONL round-trip");
  assert.deepEqual(rt.process, demo.process, "process survives the JSONL round-trip");
  assert.equal(rt.firstPrompt, demo.firstPrompt);
  assert.equal(rt.updatedAt, demo.updatedAt);
  assert.equal(rt.entries.length, demo.entries.length, "session_info entry is part of the fixture");
  assert.ok(rt.entries.find((x) => x.id === "e11")?.onMain, "leaf e11 stays on main");
  const demoMain = demo.entries.filter((x) => x.onMain).map((x) => x.id);
  const rtMain = rt.entries.filter((x) => x.onMain).map((x) => x.id);
  assert.deepEqual(rtMain, demoMain, "main-branch chain identical after round-trip");
  // real-format branch_summary: abandoned b1 branch is eliminated
  const divs = computeDivergences(demo.entries);
  const abandoned = divs.find((d) => d.rootId === "b1");
  assert.ok(abandoned, "demo has the CSS detour branch");
  assert.equal(abandoned.hasSummary, true, "real-layout summary closes b1");
});

test("freezeSessionAt: truncates, recomputes stats, does not mutate cache", () => {
  const rel = "freeze-test/sample.jsonl";
  mkdirSync(join(DIR, "freeze-test"), { recursive: true });
  writeFileSync(join(DIR, rel), demoSessionJsonl());
  const full = getSession(rel);
  assert.ok(full);
  const fullEntryCount = full.entries.length;
  const fullMessages = full.messageCount;
  const fullOffMain = full.signatures.offMainEntries;

  // freeze at e5 — before the abandoned branch and the rest of the session
  const frozen = freezeSessionAt(full, "e5");
  assert.ok(frozen);
  assert.equal(frozen.entries[frozen.entries.length - 1].id, "e5");
  assert.ok(frozen.entries.length < fullEntryCount);
  assert.ok(
    frozen.messageCount < fullMessages,
    "messageCount must be recomputed over the prefix, not leaked from the full session",
  );
  assert.ok(
    frozen.signatures.offMainEntries <= fullOffMain,
    "signatures must be recomputed over the frozen prefix",
  );
  assert.ok(frozen.process, "process recomputed on the freeze");
  assert.ok(
    frozen.process.label === "clean" || frozen.process.label === "messy" || frozen.process.label === "looping",
  );
  // main branch recomputed: at e5 the leaf is e5, so e5 is on main
  assert.equal(frozen.entries.find((e) => e.id === "e5")?.onMain, true);

  // cache not mutated — full fetch still has all entries and original stats
  const again = getSession(rel);
  assert.ok(again);
  assert.equal(again.entries.length, fullEntryCount);
  assert.equal(again.messageCount, fullMessages);
  assert.equal(again.signatures.offMainEntries, fullOffMain);

  assert.equal(freezeSessionAt(full, "does-not-exist"), null);
});
