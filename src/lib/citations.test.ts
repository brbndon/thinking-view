import test from "node:test";
import assert from "node:assert/strict";
import { linkifySegments, verifyCitations } from "./citations.ts";

const IDS = ["e1", "e2", "e4", "a1b2c3d4"];

test("citations: finds session entry ids with counts", () => {
  const c = verifyCitations("Move e2 was key; e2 again. e1 helped. Nothing else.", IDS);
  assert.deepEqual(c.found, [
    { id: "e2", count: 2 },
    { id: "e1", count: 1 },
  ]);
  assert.equal(c.foundCount, 3);
  assert.deepEqual(c.unknown, []);
  assert.equal(c.unknownCount, 0);
});

test("citations: word boundaries — e1 does not match inside e10", () => {
  const c = verifyCitations("e10 is a compaction, e1 is a prompt.", IDS);
  assert.deepEqual(c.found, [{ id: "e1", count: 1 }]);
});

test("citations: 8-hex tokens not in the session are flagged", () => {
  const c = verifyCitations("Saw deadbeef and DEADBEEF plus real a1b2c3d4.", IDS);
  assert.deepEqual(c.found, [{ id: "a1b2c3d4", count: 1 }]);
  assert.deepEqual(c.unknown, [{ id: "deadbeef", count: 2 }], "case-insensitive, deduped");
  assert.equal(c.unknownCount, 2);
});

test("citations: empty text and no ids are safe", () => {
  assert.deepEqual(verifyCitations("", IDS).found, []);
  assert.equal(verifyCitations("", IDS).foundCount, 0);
  assert.equal(verifyCitations("plain text without ids", []).foundCount, 0);
  assert.equal(verifyCitations("plain text", IDS).unknownCount, 0);
});

test("citations: longer hex runs are not id-shaped", () => {
  const c = verifyCitations("sha256 abcdef0123456789 hash", IDS);
  assert.equal(c.unknownCount, 0, "12-hex run is not an 8-hex id");
});

test("linkify: every known id becomes a segment, plain text stays intact", () => {
  const segs = linkifySegments("Check e2 then e4.", IDS);
  assert.deepEqual(segs, [
    { text: "Check " },
    { text: "e2", entryId: "e2" },
    { text: " then " },
    { text: "e4", entryId: "e4" },
    { text: "." },
  ]);
});

test("linkify: ids at the edges and no-id text", () => {
  assert.deepEqual(linkifySegments("e1", IDS), [{ text: "e1", entryId: "e1" }]);
  assert.deepEqual(linkifySegments("nothing here", IDS), [{ text: "nothing here" }]);
  assert.deepEqual(linkifySegments("e10", IDS), [{ text: "e10" }], "not a known id");
});
