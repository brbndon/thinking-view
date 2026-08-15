import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Must be set before the route module is imported: SESSION_DIR is read at
// module load time.
process.env.PI_SESSIONS_DIR = mkdtempSync(join(tmpdir(), "tv-route-test-"));
const DIR = process.env.PI_SESSIONS_DIR;

const { GET } = await import("../app/api/sessions/[id]/route.ts");
const { demoSessionJsonl } = await import("./sample.ts");
const { encodeSessionId } = await import("./ids.ts");

const REL = "route-test/sample.jsonl";
mkdirSync(join(DIR, "route-test"), { recursive: true });
writeFileSync(join(DIR, REL), demoSessionJsonl());

const SID = encodeSessionId(REL);
const url = (until?: string) =>
  `http://localhost/api/sessions/${SID}${until ? `?until=${encodeURIComponent(until)}` : ""}`;
const call = (u: string) => GET(new Request(u), { params: Promise.resolve({ id: SID }) });

test("route: full session returns entries and stats", async () => {
  const res = await call(url());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.entries.length > 0);
  assert.ok(typeof body.messageCount === "number");
  assert.ok(body.signatures, "signatures present");
  assert.ok(body.process, "process present");
  assert.ok(["clean", "messy", "looping"].includes(body.process.label));
});

test("route: ?until truncates and recomputes stats (no full-session leak)", async () => {
  const full = await (await call(url())).json();
  const eid = full.entries[Math.floor(full.entries.length / 2)].id;
  const res = await call(url(eid));
  assert.equal(res.status, 200);
  const frozen = await res.json();
  assert.equal(frozen.entries[frozen.entries.length - 1].id, eid, "ends at the freeze point");
  assert.ok(frozen.entries.length < full.entries.length);
  assert.ok(
    frozen.messageCount <= full.messageCount,
    "messageCount recomputed over the prefix",
  );
  assert.ok(
    frozen.signatures.offMainEntries <= full.signatures.offMainEntries,
    "signatures recomputed over the prefix",
  );
  assert.ok(frozen.process, "process recomputed over the prefix");
  assert.equal(frozen.createdAt, full.createdAt, "identity preserved");
});

test("route: ?until with an unknown entry id returns 404", async () => {
  const res = await call(url("does-not-exist"));
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error, "Entry not found");
});

test("route: invalid session id returns 400", async () => {
  const res = await GET(new Request("http://localhost/api/sessions/!!!!"), {
    params: Promise.resolve({ id: "!!!!" }),
  });
  assert.equal(res.status, 400);
});

test("route: traversal id never reads a file outside the store", async () => {
  // the decoded path escapes the store dir; realpathInside rejects it and
  // the route 404s before any read
  const bad = encodeSessionId("../../etc/passwd");
  const res = await GET(new Request(`http://localhost/api/sessions/${bad}`), {
    params: Promise.resolve({ id: bad }),
  });
  assert.notEqual(res.status, 200);
  assert.equal(res.status, 404);
});
