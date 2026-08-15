"use client";

import Link from "next/link";
import type { SessionSummary } from "@/lib/sessions";
import { encodeSessionId } from "@/lib/ids";
import { fmtAgo, fmtCost, fmtDate, fmtTokens } from "@/lib/format";
import { LiveDot, ModelBadge } from "./ui";
import { ProcessBadge } from "./process-badge";
import { HarvestButton } from "./harvest-button";

export function SessionRow({ s, harvested }: { s: SessionSummary; harvested: boolean }) {
  const title = s.name ?? s.firstPrompt ?? "(untitled session)";
  const totalChars = s.thinkingChars + s.responseChars;
  const share = totalChars > 0 ? s.thinkingChars / totalChars : 0;
  const sessionId = encodeSessionId(s.relPath);
  const input = {
    origin: typeof window !== "undefined" ? window.location.origin : "",
    sessionId,
    title,
    cwd: s.cwd,
    models: s.models,
    createdAt: s.createdAt,
    ...(s.parentSession ? { parentSessionId: encodeSessionId(s.parentSession) } : {}),
  };

  return (
    <Link
      href={`/session/${sessionId}`}
      className="group block border-b border-hairline/80 px-3 py-4 transition-colors hover:bg-raise/45 sm:px-4"
    >
      <div className="flex items-center gap-3">
        <span
          className="min-w-0 flex-1 truncate font-sans text-[15px] font-medium tracking-[-0.01em] text-inktext transition-colors group-hover:text-ember"
          title={title}
        >
          {title}
        </span>
        {s.isLive && (
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ember-dim">
            <LiveDot live /> live
          </span>
        )}
        {harvested && (
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ok">harvested</span>
        )}
        <span className="whitespace-nowrap font-mono text-[11px] text-faint">
          {fmtDate(s.updatedAt)}
        </span>
        <span className="hidden whitespace-nowrap font-mono text-[11px] text-faint sm:inline">
          {fmtAgo(s.updatedAt)}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <HarvestButton
          input={input}
          stopRowNav
          className="rounded border border-ember-line/50 bg-ember/10 px-2 py-0.5 font-mono text-[10px] text-ember hover:bg-ember/20 md:hidden"
        />
        {s.models.map((m) => (
          <ModelBadge key={m} model={m} />
        ))}
        <ProcessBadge score={s.process} signatures={s.signatures} />
        <span className="font-mono text-[11px] text-faint">{s.messageCount} msgs</span>
        <span className="font-mono text-[11px] text-faint">
          {fmtTokens(s.tokensIn + s.tokensOut)} tok
        </span>
        <span className="font-mono text-[11px] text-faint">{fmtCost(s.cost)}</span>
        {s.hasBranches && (
          <span className="font-mono text-[11px] text-faint">branched</span>
        )}
        <span className="ml-auto hidden items-center gap-1.5 md:flex">
          <HarvestButton
            input={input}
            stopRowNav
            className="rounded border border-ember-line/50 bg-ember/10 px-2 py-0.5 font-mono text-[10px] text-ember hover:bg-ember/20"
          />
          <span
            className="h-1 w-16 overflow-hidden rounded-full bg-raise/80"
            title={`${Math.round(share * 100)}% of written text was reasoning`}
          >
            <span
              className="block h-full rounded-full bg-ember/70"
              style={{ width: `${Math.max(2, Math.round(share * 100))}%` }}
            />
          </span>
          <span className="font-mono text-[10px] text-faint">{Math.round(share * 100)}% thought</span>
        </span>
      </div>
    </Link>
  );
}
