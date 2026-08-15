import type { FailureSignatures } from "./signatures.ts";

export type ProcessLabel = "clean" | "messy" | "looping";

export interface ProcessScore {
  label: ProcessLabel;
  reasons: string[];
}

export type ProcessChipKind = "failed" | "redos" | "recovered" | "churn";

export interface ProcessChip {
  kind: ProcessChipKind;
  label: string;
}

function maxChurn(sig: FailureSignatures): number {
  let max = 0;
  for (const [, n] of sig.churnFiles) if (n > max) max = n;
  return max;
}

export function scoreProcess(sig: FailureSignatures): ProcessScore {
  const reasons: string[] = [];
  if (sig.recoveries >= 2) reasons.push("recoveries>=2");
  if (sig.failedCalls >= 3 && sig.redoLoops >= 3) reasons.push("failedCalls>=3&&redoLoops>=3");
  if (sig.failedCalls >= 2 && maxChurn(sig) >= 6) reasons.push("failedCalls>=2&&churn>=6");
  if (reasons.length) return { label: "looping", reasons };

  if (sig.failedCalls >= 1) reasons.push("failedCalls>=1");
  if (sig.recoveries === 1) reasons.push("recoveries===1");
  if (sig.redoLoops >= 3) reasons.push("redoLoops>=3");
  if (reasons.length) return { label: "messy", reasons };
  return { label: "clean", reasons };
}

export function fileBasename(p: string): string {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return i === -1 ? p : p.slice(i + 1);
}

export function processChips(sig: FailureSignatures): ProcessChip[] {
  const chips: ProcessChip[] = [];
  if (sig.failedCalls > 0) chips.push({ kind: "failed", label: `${sig.failedCalls} failed` });
  if (sig.redoLoops > 0) chips.push({ kind: "redos", label: `${sig.redoLoops} redos` });
  if (sig.recoveries > 0) chips.push({ kind: "recovered", label: `${sig.recoveries} recovered` });
  const top = sig.churnFiles[0];
  if (top && top[1] > 0) chips.push({ kind: "churn", label: `${fileBasename(top[0])}×${top[1]}` });
  return chips;
}
