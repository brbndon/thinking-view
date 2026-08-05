import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTree } from "./tree.ts";

interface E {
  id: string;
  parentId: string | null;
  depth: number;
  onMain: boolean;
}

const e = (id: string, parentId: string | null): E => ({ id, parentId, depth: 0, onMain: false });

test("computeTree: depth and main-branch chain on a branched tree", () => {
  const entries = [
    e("r", null),
    e("a", "r"),
    e("b", "a"),
    e("c", "a"), // branch fork
    e("d", "c"), // leaf (last entry => main branch)
  ];
  computeTree(entries);
  assert.deepEqual(
    entries.map((x) => [x.id, x.depth, x.onMain]),
    [
      ["r", 0, true],
      ["a", 1, true],
      ["b", 2, false], // abandoned branch
      ["c", 2, true],
      ["d", 3, true],
    ],
  );
});

test("computeTree: SSE merge path (fragments with unknown parents)", () => {
  // client state from a GET, plus a delta fragment that references it
  const got = [e("r", null), e("a", "r")];
  const delta = [e("b", "a"), e("c", "b")];
  const merged = computeTree([...got, ...delta]);
  assert.deepEqual(
    merged.map((x) => [x.id, x.depth, x.onMain]),
    [
      ["r", 0, true],
      ["a", 1, true],
      ["b", 2, true],
      ["c", 3, true],
    ],
  );
});

test("computeTree: orphaned parents and empty lists are safe", () => {
  const orphan = [e("x", "missing"), e("y", "x")];
  computeTree(orphan);
  assert.equal(orphan[0].depth, 0);
  assert.equal(orphan[1].depth, 1);
  assert.equal(orphan[1].onMain, true);
  computeTree([]);
});

test("computeTree: parent cycles terminate (self-loop and 2-cycle)", () => {
  const self = e("a", "a");
  computeTree([self]);
  assert.equal(self.onMain, true, "self-loop entry is its own leaf chain");
  assert.ok(self.depth > 10_000, "depth is capped by the cycle guard");

  const x = e("x", "y");
  const y = e("y", "x");
  computeTree([x, y]);
  assert.equal(x.onMain, true);
  assert.equal(y.onMain, true);
  assert.ok(x.depth > 10_000, "depth is capped by the cycle guard");
  assert.ok(y.depth > 10_000);
});
