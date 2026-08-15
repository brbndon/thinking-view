import test from "node:test";
import assert from "node:assert/strict";
import {
  addSaveState,
  pruneSaveStates,
  removeSaveState,
  saveStatesForSession,
  SAVE_STATES_KEY,
  type SaveStateStorage,
} from "./bookmarks.ts";

function fakeStorage(init: Record<string, string> = {}): SaveStateStorage {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test("bookmarks: add, read back, and remove per session", () => {
  const s = fakeStorage();
  const after = addSaveState(s, { sessionId: "s1", entryId: "e1" });
  assert.equal(after.length, 1);
  assert.equal(after[0].sessionId, "s1");
  assert.equal(after[0].entryId, "e1");
  assert.ok(after[0].createdAt, "createdAt is set");
  assert.equal(saveStatesForSession(s, "s1").length, 1);
  assert.deepEqual(removeSaveState(s, "s1", "e1"), []);
  assert.equal(saveStatesForSession(s, "s1").length, 0);
});

test("bookmarks: sessions are isolated and newest first", async () => {
  const s = fakeStorage();
  addSaveState(s, { sessionId: "s1", entryId: "e1" });
  await new Promise((r) => setTimeout(r, 2));
  addSaveState(s, { sessionId: "s1", entryId: "e2" });
  addSaveState(s, { sessionId: "s2", entryId: "e1" });
  const s1 = saveStatesForSession(s, "s1");
  assert.deepEqual(
    s1.map((x) => x.entryId),
    ["e2", "e1"],
  );
  assert.deepEqual(
    saveStatesForSession(s, "s2").map((x) => x.entryId),
    ["e1"],
  );
});

test("bookmarks: adding the same entry twice is idempotent", () => {
  const s = fakeStorage();
  addSaveState(s, { sessionId: "s1", entryId: "e1" });
  addSaveState(s, { sessionId: "s1", entryId: "e1" });
  assert.equal(saveStatesForSession(s, "s1").length, 1);
});

test("bookmarks: corrupt or wrong-shaped storage is tolerated", () => {
  const corrupt = fakeStorage({ [SAVE_STATES_KEY]: "not json" });
  assert.deepEqual(saveStatesForSession(corrupt, "s1"), []);
  const wrong = fakeStorage({ [SAVE_STATES_KEY]: JSON.stringify([{ foo: 1 }]) });
  assert.deepEqual(saveStatesForSession(wrong, "s1"), []);
  // writes still work after a corrupt read
  const after = addSaveState(corrupt, { sessionId: "s1", entryId: "e1" });
  assert.equal(after.length, 1);
});

test("bookmarks: missing storage is a safe no-op", () => {
  assert.deepEqual(saveStatesForSession(undefined, "s1"), []);
  assert.deepEqual(addSaveState(undefined, { sessionId: "s1", entryId: "e1" }), []);
  assert.deepEqual(removeSaveState(undefined, "s1", "e1"), []);
});

test("bookmarks: prune drops stale entry and session ids", () => {
  const s = fakeStorage();
  addSaveState(s, { sessionId: "s1", entryId: "e1" });
  addSaveState(s, { sessionId: "s1", entryId: "gone" });
  addSaveState(s, { sessionId: "deleted-session", entryId: "e1" });
  const liveSessions = new Set(["s1"]);
  const liveEntries = new Set(["e1"]);
  const kept = pruneSaveStates(
    s,
    (x) => liveSessions.has(x.sessionId) && liveEntries.has(x.entryId),
    "s1",
  );
  assert.deepEqual(
    kept.map((x) => x.entryId),
    ["e1"],
  );
  assert.equal(saveStatesForSession(s, "deleted-session").length, 0);
});
