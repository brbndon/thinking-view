import test from "node:test";
import assert from "node:assert/strict";
import { scoreProcess, processChips } from "./process.ts";
import type { FailureSignatures } from "./signatures.ts";

const EMPTY: FailureSignatures = {
  failedCalls: 0,
  failedTools: [],
  errorOutputs: 0,
  redoLoops: 0,
  redoTools: [],
  recoveries: 0,
  recoveryTools: [],
  churnFiles: [],
  compactions: 0,
  branchSummaries: 0,
  offMainEntries: 0,
};

function sig(over: Partial<FailureSignatures>): FailureSignatures {
  return { ...EMPTY, ...over };
}

test("process: empty signatures are clean with no reasons or chips", () => {
  assert.deepEqual(scoreProcess(EMPTY), { label: "clean", reasons: [] });
  assert.deepEqual(processChips(EMPTY), []);
});

test("process: one failed call is messy", () => {
  const s = scoreProcess(sig({ failedCalls: 1 }));
  assert.equal(s.label, "messy");
  assert.deepEqual(s.reasons, ["failedCalls>=1"]);
});

test("process: one recovery is messy", () => {
  const s = scoreProcess(sig({ recoveries: 1 }));
  assert.equal(s.label, "messy");
  assert.deepEqual(s.reasons, ["recoveries===1"]);
});

test("process: three redos and zero failures is messy, not looping", () => {
  const s = scoreProcess(sig({ redoLoops: 3 }));
  assert.equal(s.label, "messy");
  assert.deepEqual(s.reasons, ["redoLoops>=3"]);
});

test("process: two redos and zero failures is clean", () => {
  assert.deepEqual(scoreProcess(sig({ redoLoops: 2 })), { label: "clean", reasons: [] });
});

test("process: two recoveries is looping", () => {
  const s = scoreProcess(sig({ recoveries: 2 }));
  assert.equal(s.label, "looping");
  assert.deepEqual(s.reasons, ["recoveries>=2"]);
});

test("process: three failures and three redos is looping", () => {
  const s = scoreProcess(sig({ failedCalls: 3, redoLoops: 3 }));
  assert.equal(s.label, "looping");
  assert.deepEqual(s.reasons, ["failedCalls>=3&&redoLoops>=3"]);
});

test("process: two failures plus churn 6 is looping", () => {
  const s = scoreProcess(sig({ failedCalls: 2, churnFiles: [["src/auth.ts", 6]] }));
  assert.equal(s.label, "looping");
  assert.deepEqual(s.reasons, ["failedCalls>=2&&churn>=6"]);
});

test("process: churn-only is clean (good sessions edit the same file)", () => {
  assert.deepEqual(
    scoreProcess(sig({ churnFiles: [["src/App.tsx", 8]] })),
    { label: "clean", reasons: [] },
  );
});

test("process: errorOutputs, offMainEntries, and compactions do not drive the label", () => {
  assert.deepEqual(
    scoreProcess(sig({ errorOutputs: 9, offMainEntries: 12, compactions: 4 })),
    { label: "clean", reasons: [] },
  );
});

test("process: looping does not also list messy reasons", () => {
  const s = scoreProcess(sig({ recoveries: 2, failedCalls: 4, redoLoops: 5 }));
  assert.equal(s.label, "looping");
  assert.ok(!s.reasons.includes("failedCalls>=1"));
  assert.ok(!s.reasons.includes("redoLoops>=3"));
  assert.ok(s.reasons.includes("recoveries>=2"));
  assert.ok(s.reasons.includes("failedCalls>=3&&redoLoops>=3"));
});

test("process: chips omit zeros and show top churn basename", () => {
  assert.deepEqual(
    processChips(sig({ failedCalls: 3, redoLoops: 5, recoveries: 2, churnFiles: [["src/lib/auth.ts", 8], ["b.ts", 3]] })),
    [
      { kind: "failed", label: "3 failed" },
      { kind: "redos", label: "5 redos" },
      { kind: "recovered", label: "2 recovered" },
      { kind: "churn", label: "auth.ts×8" },
    ],
  );
});

test("process: windows-style churn paths still basename", () => {
  assert.deepEqual(processChips(sig({ churnFiles: [["src\\lib\\auth.ts", 4]] })), [
    { kind: "churn", label: "auth.ts×4" },
  ]);
});
