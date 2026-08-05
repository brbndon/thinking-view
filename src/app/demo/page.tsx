"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { buildDemoSession } from "@/lib/demo";
import { filterEntries } from "@/lib/filter";
import { fmtCost, fmtDuration, fmtTokens } from "@/lib/format";
import { Segmented, Stat, Wordmark, Hint } from "@/components/ui";
import { ScaleMenu } from "@/components/scale-menu";
import { Timeline } from "@/components/timeline";
import { ExportMenu } from "@/components/export-menu";
import { ReasoningOutline } from "@/components/reasoning-outline";
import { DivergenceMap } from "@/components/divergence-map";

/**
 * Sample session — lets newcomers click through the interface (reasoning
 * blocks, tool calls, branches, markers) before they have real pi sessions.
 */
export default function DemoPage() {
  const session = useMemo(() => buildDemoSession(), []);
  const [all, setAll] = useState(false);
  const [thinkingOnly, setThinkingOnly] = useState(false);
  const [fullReasoning, setFullReasoning] = useState(false);

  const totalChars = session.thinkingChars + session.responseChars;
  const thoughtShare = totalChars
    ? Math.round((session.thinkingChars / totalChars) * 100)
    : 0;
  const visible = filterEntries(session.entries, { all, thinkingOnly });

  return (
    <main className="mx-auto max-w-3xl px-5 pb-24">
      {/* top bar */}
      <header className="sticky top-0 z-10 -mx-5 mb-6 border-b border-hairline bg-ink/85 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="font-mono text-[12px] text-faint transition-colors hover:text-inktext"
          >
            ← sessions
          </Link>
          <Wordmark />
          <ScaleMenu />
          <span className="ml-auto rounded border border-hairline px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
            sample
          </span>
        </div>
      </header>

      {/* notice */}
      <div className="mb-6 rounded-lg border border-dashed border-hairline px-4 py-3">
        <p className="font-serif text-[14px] italic text-mute">
          This is a made-up conversation, shown so you can try the interface.
        </p>
        <p className="mt-1 font-sans text-[12.5px] text-faint">
          Everything here behaves exactly like a real session — expand the
          reasoning, open the tool calls, switch views. Your own conversations
          appear on the{" "}
          <Link href="/" className="text-ember-dim hover:text-ember">
            sessions page
          </Link>
          ; the{" "}
          <Link href="/guide" className="text-ember-dim hover:text-ember">
            guide
          </Link>{" "}
          explains what each element means.
        </p>
      </div>

      {/* identity */}
      <div className="mb-6">
        <h1 className="font-sans text-[21px] leading-snug text-inktext">
          {session.name}
        </h1>
        <p className="mt-1 line-clamp-2 font-sans text-[13.5px] text-mute">
          {session.firstPrompt}
        </p>
        <p className="mt-2 font-mono text-[11.5px] text-faint">{session.cwd}</p>
        <p className="mt-1 font-mono text-[10.5px] text-faint">
          synthetic · {fmtDuration(session.createdAt, session.updatedAt)} long
        </p>
      </div>

      {/* stats + controls */}
      <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-hairline bg-panel/50 px-4 py-3">
        <Stat
          label="msgs"
          value={String(session.messageCount)}
          hint="Number of messages in the session — every prompt, answer, and tool result."
        />
        <Stat
          label="tokens"
          value={`${fmtTokens(session.tokensIn)}→${fmtTokens(session.tokensOut)}`}
          hint="The model's unit of reading and writing. Left: tokens sent in (your prompts plus everything the model read back). Right: tokens the model generated. Roughly 4 characters per token."
        />
        <Stat
          label="cost"
          value={fmtCost(session.cost)}
          hint="Estimated cost of the model usage in this session."
        />
        <Stat
          label="reasoned"
          value={`${thoughtShare}%`}
          ember={thoughtShare > 0}
          hint="Share of the assistant's writing that was private reasoning rather than the visible answer."
        />
        <Stat
          label="tools"
          value={String(session.toolCallCount)}
          hint="How many times the assistant used a tool — reading a file, editing code, running a command."
        />
        {session.hasBranches && (
          <Stat
            label="branches"
            value="yes"
            hint="At some point the assistant explored an alternate path and left it behind. Switch to “all entries” to see it."
          />
        )}
        <div className="ml-auto flex items-center gap-2">
          <ExportMenu session={session} all={all} />
          <span className="flex items-center gap-1.5">
            <Segmented
              options={[
                { value: "main", label: "main branch" },
                { value: "all", label: "all entries" },
              ]}
              value={all ? "all" : "main"}
              onChange={(v) => setAll(v === "all")}
            />
            <Hint
              text="Main branch: the path that led to the final result. All entries: every path explored, including abandoned ones (indented and tagged)."
              align="right"
            />
          </span>
          <span className="flex items-center gap-1.5">
            <button
              onClick={() => setThinkingOnly((v) => !v)}
              aria-pressed={thinkingOnly}
              className={`rounded-lg border px-3 py-1 font-mono text-[11px] transition-colors ${
                thinkingOnly
                  ? "border-ember-line/70 bg-ember/15 text-ember"
                  : "border-hairline bg-panel text-faint hover:text-mute"
              }`}
            >
              {thinkingOnly ? "thinking only ◉" : "thinking only"}
            </button>
            <Hint
              text="Hide answers and tools — read just the reasoning, like a trace of the assistant's thinking."
              align="right"
            />
          </span>
          <span className="flex items-center gap-1.5">
            <button
              onClick={() => setFullReasoning((v) => !v)}
              aria-pressed={fullReasoning}
              className={`rounded-lg border px-3 py-1 font-mono text-[11px] transition-colors ${
                fullReasoning
                  ? "border-ember-line/70 bg-ember/15 text-ember"
                  : "border-hairline bg-panel text-faint hover:text-mute"
              }`}
            >
              {fullReasoning ? "full reasoning ◉" : "full reasoning"}
            </button>
            <Hint
              text="Off (default): very long reasoning blocks are cut at 6,000 characters with a “show full” button. On: render every block in full."
              align="right"
            />
          </span>
        </div>
      </div>

      {/* reasoning outline */}
      <ReasoningOutline entries={visible} />

      {/* abandoned paths */}
      <DivergenceMap entries={session.entries} />

      <Timeline
        entries={session.entries}
        all={all}
        thinkingOnly={thinkingOnly}
        fullReasoning={fullReasoning}
      />

      <footer className="mt-16 text-center font-mono text-[10px] text-faint">
        <Link href="/guide" className="transition-colors hover:text-ember-dim">
          how to read this — the guide →
        </Link>
      </footer>
    </main>
  );
}
