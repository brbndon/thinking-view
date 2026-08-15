import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameOrigin } from "./same-origin.ts";

/** Build a Request whose url host can diverge from the Host header (Next rewrite). */
function req(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { headers });
}

test("isSameOrigin: 127.0.0.1 Origin allowed when Host matches (Next rewrites url to localhost)", () => {
  // Browser on http://127.0.0.1:3000; Next rewrites req.url host to localhost:3000.
  const r = req("http://localhost:3000/api/distills", {
    Origin: "http://127.0.0.1:3000",
    Host: "127.0.0.1:3000",
  });
  assert.equal(isSameOrigin(r), true);
});

test("isSameOrigin: missing Origin is allowed (curl/agents/tests)", () => {
  assert.equal(isSameOrigin(req("http://localhost:3000/api/distills")), true);
});

test("isSameOrigin: Origin null is rejected", () => {
  assert.equal(
    isSameOrigin(req("http://localhost:3000/api/distills", { Origin: "null" })),
    false,
  );
});

test("isSameOrigin: foreign Origin is rejected even if Host is local", () => {
  assert.equal(
    isSameOrigin(
      req("http://localhost:3000/api/distills", {
        Origin: "http://evil.example",
        Host: "127.0.0.1:3000",
      }),
    ),
    false,
  );
});

test("isSameOrigin: Origin matching req.url host is allowed (no Host header)", () => {
  assert.equal(
    isSameOrigin(
      req("http://localhost:3000/api/distills", {
        Origin: "http://localhost:3000",
      }),
    ),
    true,
  );
});
