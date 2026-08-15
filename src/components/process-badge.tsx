"use client";

import type { FailureSignatures } from "@/lib/signatures";
import { processChips, type ProcessScore } from "@/lib/process";

const LABEL_CLASS: Record<ProcessScore["label"], string> = {
  clean: "border-ok/40 text-ok",
  messy: "border-ember-line/60 text-ember",
  looping: "border-err/40 text-err",
};

export function ProcessBadge({
  score,
  signatures,
}: {
  score: ProcessScore;
  signatures: FailureSignatures;
}) {
  const chips = processChips(signatures);
  const title =
    score.reasons.length > 0
      ? score.reasons.join(", ")
      : "process looks clean — not a judgment of the answer";
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        title={title}
        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${LABEL_CLASS[score.label]}`}
      >
        {score.label}
      </span>
      {chips.map((c) => (
        <span
          key={c.kind}
          className="rounded-md border border-hairline px-1.5 py-0.5 font-mono text-[10px] text-faint"
        >
          {c.label}
        </span>
      ))}
    </span>
  );
}
