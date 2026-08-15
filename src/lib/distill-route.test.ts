import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Must be set before the route module is imported: SESSION_DIR is read at
// module load time.
process.env.PI_SESSIONS_DIR = mkdtempSync(join(tmpdir(), "tv-distill-test-"));
const DIR = process.env.PI_SESSIONS_DIR;

const { GET } = await import("../app/api/distill/[id]/route.ts");
const { demoSessionJsonl } = await import("./sample.ts");
const { encodeSessionId } = await import("./ids.ts");
const { getSession, freezeSessionAt } = await import("./sessions.ts");

const REL = "distill-test/sample.jsonl";
mkdirSync(join(DIR, "distill-test"), { recursive: true });
writeFileSync(join(DIR, REL), demoSessionJsonl());

const SID = encodeSessionId(REL);
const call = (u: string) => GET(new Request(u), { params: Promise.resolve({ id: SID }) });

test("distill route: returns a digest with turns and signals", async () => {
  const res = await call(`http://localhost/api/distill/${SID}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.kind, "digest");
  assert.equal(body.mode, "digest");
  assert.equal(body.meta.turns, 1);
  assert.equal(body.turns[0].promptEntryId, "e1");
  assert.ok(body.signatures, "signatures present");
  assert.ok(body.divergences.length > 0, "divergence map present");
  assert.ok(body.turns[0].flags.firstTrySuccess, "per-turn flags present");
});

test("distill route: ?until freezes the digest at an entry", async () => {
  const full = await (await call(`http://localhost/api/distill/${SID}`)).json();
  const session = getSession(REL)!;
  const frozen = freezeSessionAt(session, "e4");
  assert.ok(frozen, "freeze resolves");
  const res = await call(`http://localhost/api/distill/${SID}?until=e4`);
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(
    d.meta.entryCount,
    frozen.entries.filter((e) => e.onMain).length,
    "digest covers exactly the frozen main branch",
  );
  const last = d.turns[0].assistantMessages[d.turns[0].assistantMessages.length - 1];
  assert.equal(last.entryId, "e4", "the frozen digest ends at the freeze point");
  assert.ok(d.meta.entryCount < full.meta.entryCount);
});

test("distill route: ?until with an unknown entry id returns 404", async () => {
  const res = await call(`http://localhost/api/distill/${SID}?until=nope`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "Entry not found");
});

test("distill route: invalid mode returns 400", async () => {
  const res = await call(`http://localhost/api/distill/${SID}?mode=everything`);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /mode must be one of/);
});

test("distill route: signals mode prunes transcripts", async () => {
  const res = await call(`http://localhost/api/distill/${SID}?mode=signals`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.turns[0].prompt, undefined);
  assert.equal(body.turns[0].assistantMessages.length, 0);
  assert.ok(body.signatures);
});

test("distill route: invalid maxThinkingChars returns 400", async () => {
  const bad = await call(`http://localhost/api/distill/${SID}?maxThinkingChars=abc`);
  assert.equal(bad.status, 400);
  const neg = await call(`http://localhost/api/distill/${SID}?maxThinkingChars=-5`);
  assert.equal(neg.status, 400);
});

test("distill route: maxThinkingChars caps thinking and flags it", async () => {
  const res = await call(`http://localhost/api/distill/${SID}?maxThinkingChars=50`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.meta.truncatedThinking, 3);
  assert.ok(body.turns[0].assistantMessages[0].thinkingTruncated);
});

test("distill route: invalid session id returns 400", async () => {
  const res = await GET(new Request("http://localhost/api/distill/!!!not-base64url!!!"), {
    params: Promise.resolve({ id: "!!!not-base64url!!!" }),
  });
  assert.equal(res.status, 400);
});
