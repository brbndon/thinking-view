import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Must be set before the route modules are imported: SESSION_DIR and
// DISTILLS_DIR are read at module load time.
process.env.PI_SESSIONS_DIR = mkdtempSync(join(tmpdir(), "tv-distill-api-sess-"));
process.env.DISTILLS_DIR = mkdtempSync(join(tmpdir(), "tv-distill-api-store-"));
const SESSION_DIR = process.env.PI_SESSIONS_DIR;

const { GET: listGET, POST } = await import("../app/api/distills/route.ts");
const { GET: itemGET, DELETE } = await import("../app/api/distills/[id]/route.ts");
const { demoSessionJsonl } = await import("./sample.ts");
const { encodeSessionId } = await import("./ids.ts");

const REL = "distill-api/sample.jsonl";
mkdirSync(join(SESSION_DIR, "distill-api"), { recursive: true });
writeFileSync(join(SESSION_DIR, REL), demoSessionJsonl());
const SID = encodeSessionId(REL);

const TEXT = "The key move was e2 (read the file before acting); e4 confirmed it. deadbeef.";
const listUrl = "http://localhost/api/distills";

test("distill API: save returns 201 and the id", async () => {
  const res = await POST(
    new Request(listUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: SID, variant: "Win distillation", model: "claude-x", text: TEXT }),
    }),
  );
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.ok(typeof body.id === "string" && body.id.length > 0);
});

test("distill API: list returns the report with a citation summary", async () => {
  const res = await listGET(new Request(listUrl));
  assert.equal(res.status, 200);
  const { distills } = (await res.json()) as {
    distills: { id: string; title: string; variant: string; model: string; chars: number; citation: { foundCount: number; unknownCount: number } }[];
  };
  assert.equal(distills.length, 1);
  assert.equal(distills[0].variant, "Win distillation");
  assert.equal(distills[0].model, "claude-x");
  assert.equal(distills[0].title, "Add a dark mode toggle to the settings screen");
  assert.equal(distills[0].chars, TEXT.length);
  assert.equal(distills[0].citation.foundCount, 2, "e2 and e4 verified");
  assert.equal(distills[0].citation.unknownCount, 1, "deadbeef flagged");
});

test("distill API: detail returns the text, full citation check, and entry ids", async () => {
  const list = (await (await listGET(new Request(listUrl))).json()).distills;
  const res = await itemGET(new Request(`${listUrl}/${list[0].id}`), {
    params: Promise.resolve({ id: list[0].id }),
  });
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.text, TEXT);
  assert.equal(d.chars, TEXT.length, "detail carries the same chars field as the list");
  assert.deepEqual(d.citation.found.map((h: { id: string }) => h.id), ["e2", "e4"]);
  assert.deepEqual(d.citation.unknown, [{ id: "deadbeef", count: 1 }]);
  assert.ok(Array.isArray(d.entryIds) && d.entryIds.includes("e1"));
});

test("distill API: cross-origin writes are rejected", async () => {
  const evil = { Origin: "http://evil.example" };
  const res = await POST(
    new Request(listUrl, {
      method: "POST",
      headers: { ...evil, "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: SID, variant: "x", text: "y" }),
    }),
  );
  assert.equal(res.status, 403);
  const nullOrigin = await POST(
    new Request(listUrl, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: SID, variant: "x", text: "y" }),
    }),
  );
  assert.equal(nullOrigin.status, 403);
  const del = await DELETE(new Request(`${listUrl}/whatever`, { headers: evil }), {
    params: Promise.resolve({ id: "whatever" }),
  });
  assert.equal(del.status, 403);
  const list = (await (await listGET(new Request(listUrl))).json()).distills;
  assert.equal(list.length, 1, "only the legitimate save survived; rejected writes stored nothing");
});

test("distill API: 127.0.0.1 Origin allowed when Host matches (Next rewrites url to localhost)", async () => {
  // Browser on 127.0.0.1:3000; Next may present req.url as localhost:3000.
  const res = await POST(
    new Request("http://localhost:3000/api/distills", {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:3000",
        Host: "127.0.0.1:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sessionId: SID,
        variant: "paste harvest",
        model: "paste",
        text: "Same-origin via Host header e2.",
      }),
    }),
  );
  assert.equal(res.status, 201);
});

test("distill API: ?sessionId= returns only that session's reports", async () => {
  const res = await listGET(new Request(`${listUrl}?sessionId=${encodeURIComponent(SID)}`));
  assert.equal(res.status, 200);
  const { distills } = await res.json();
  assert.ok(distills.length >= 1);
  assert.ok(distills.every((d: { sessionId: string }) => d.sessionId === SID));
});

test("distill API: ?sessionId= of an unknown session returns an empty list, not all reports", async () => {
  const res = await listGET(new Request(`${listUrl}?sessionId=no_such_session`));
  assert.equal(res.status, 200);
  const { distills } = await res.json();
  assert.equal(distills.length, 0);
});

test("distill API: empty ?sessionId= is ignored and returns all", async () => {
  const all = await (await listGET(new Request(listUrl))).json();
  const empty = await (await listGET(new Request(`${listUrl}?sessionId=`))).json();
  assert.equal(empty.distills.length, all.distills.length);
});

test("distill API: delete removes the report; unknown id 404s", async () => {
  const list = (await (await listGET(new Request(listUrl))).json()).distills;
  const id = list[0].id;
  const del = await DELETE(new Request(`${listUrl}/${id}`), {
    params: Promise.resolve({ id }),
  });
  assert.equal(del.status, 200);
  const gone = await itemGET(new Request(`${listUrl}/${id}`), {
    params: Promise.resolve({ id }),
  });
  assert.equal(gone.status, 404);
  const miss = await DELETE(new Request(`${listUrl}/${id}`), {
    params: Promise.resolve({ id }),
  });
  assert.equal(miss.status, 404);
});

test("distill API: invalid input is rejected", async () => {
  const post = (body: unknown) =>
    POST(
      new Request(listUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  assert.equal((await post({})).status, 400, "missing fields");
  assert.equal((await post({ sessionId: SID, variant: "x", text: "   " })).status, 400, "blank text");
  assert.equal((await post({ sessionId: "not-an-id", variant: "x", text: "hi" })).status, 400, "unknown session");
  assert.equal((await post({ sessionId: SID, variant: "", text: "hi" })).status, 400, "blank variant");
  const bad = await POST(new Request(listUrl, { method: "POST", body: "{oops" }));
  assert.equal(bad.status, 400, "invalid JSON");
});

test("distill API: traversal-style ids 404 instead of escaping the store", async () => {
  const res = await itemGET(new Request(`${listUrl}/..%2F..%2Fetc%2Fpasswd`), {
    params: Promise.resolve({ id: "../etc/passwd" }),
  });
  assert.equal(res.status, 404);
});
