"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { SessionSummary } from "@/lib/sessions";
import { fmtCost, fmtTokens } from "@/lib/format";
import { Wordmark } from "@/components/ui";
import { ScaleMenu } from "@/components/scale-menu";
import { SessionRow } from "@/components/session-row";
import { overviewPrompt, projectPrompt, archiveSkillPrompt, promptReviewPrompt, distillSynthesisPrompt } from "@/lib/prompts";
import { copyText } from "@/lib/copy";

interface ListData {
  sessionDir: string;
  sessions: SessionSummary[];
  models: { model: string; count: number }[];
  dirs: { dir: string; count: number }[];
  totals: { sessions: number; tokens: number; cost: number; thinkingChars: number };
}

/** Shared copy-to-clipboard button (archive / project / skill draft). */
function CopyPromptButton({
  label,
  title,
  getPrompt,
  className = "rounded border border-hairline bg-panel px-2.5 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-mute",
}: {
  label: string;
  title: string;
  getPrompt: () => string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await copyText(getPrompt());
      setCopied(true);
      setFailed(false);
    } catch {
      setCopied(false);
      setFailed(true);
    }
    window.setTimeout(() => {
      setCopied(false);
      setFailed(false);
    }, 1800);
  };
  return (
    <button
      onClick={copy}
      title={title}
      className={`${className} ${
        failed ? "border-err/40 text-err" : copied ? "border-ok/40 text-ok" : ""
      }`}
    >
      {copied ? "copied ✓" : failed ? "copy failed" : label}
    </button>
  );
}

export default function IndexPage() {
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [selectedModels, setSelectedModels] = useState<Set<string>>(new Set());
  const [selectedDir, setSelectedDir] = useState<string>("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = (await res.json()) as ListData;
        if (alive) {
          setData(d);
          setError(null);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    };
    load();
    const iv = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, []);

  // "/" focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filtered = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.sessions.filter((s) => {
      if (selectedModels.size) {
        const ok = s.models.some((m) => selectedModels.has(m));
        if (!ok) return false;
      }
      if (selectedDir && s.cwd !== selectedDir) return false;
      if (!needle) return true;
      return (
        (s.name ?? "").toLowerCase().includes(needle) ||
        (s.firstPrompt ?? "").toLowerCase().includes(needle) ||
        s.cwd.toLowerCase().includes(needle)
      );
    });
  }, [data, q, selectedModels, selectedDir]);

  const groups = useMemo(() => {
    const map = new Map<string, SessionSummary[]>();
    for (const s of filtered) {
      const dir = s.cwd || "(unknown)";
      const arr = map.get(dir) ?? [];
      arr.push(s);
      map.set(dir, arr);
    }
    return [...map.entries()].sort(
      (a, b) => b[1][0].updatedAt.localeCompare(a[1][0].updatedAt),
    );
  }, [filtered]);

  const toggleModel = (m: string) => {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  };

  return (
    <main className="mx-auto max-w-4xl px-5 pb-24">
      {/* top bar */}
      <header className="sticky top-0 z-10 -mx-5 mb-6 border-b border-hairline bg-ink/85 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-4">
          <Wordmark />
          <Link
            href="/guide"
            className="font-mono text-[11px] text-faint transition-colors hover:text-inktext"
          >
            guide
          </Link>
          <Link
            href="/distills"
            className="font-mono text-[11px] text-faint transition-colors hover:text-inktext"
          >
            distills
          </Link>
          <ScaleMenu />
          {data && (
            <div className="ml-auto hidden items-center gap-4 font-mono text-[11px] text-faint sm:flex">
              <span>{data.totals.sessions} sessions</span>
              <span>{fmtTokens(data.totals.tokens)} tokens</span>
              <span>{fmtCost(data.totals.cost)}</span>
            </div>
          )}
        </div>
      </header>

      {/* controls */}
      <div className="mb-5 flex flex-col gap-3">
        <input
          ref={searchRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search prompts…  ( / )"
          spellCheck={false}
          className="w-full rounded-lg border border-hairline bg-panel px-3.5 py-2 font-sans text-[14px] text-inktext outline-none transition-colors placeholder:text-faint focus:border-ember-line/60"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {data?.models.map(({ model, count }) => {
            const active = selectedModels.has(model);
            return (
              <button
                key={model}
                onClick={() => toggleModel(model)}
                title={`${count} session${count === 1 ? "" : "s"}`}
                className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                  active
                    ? "border-ember-line/70 bg-ember/15 text-ember"
                    : "border-hairline bg-panel text-faint hover:text-mute"
                }`}
              >
                {model.split("/").pop()}
                <span className="ml-1 opacity-60">{count}</span>
              </button>
            );
          })}
        </div>
        {data && data.dirs.length > 1 && (
          <div className="flex items-center gap-2">
            <select
              value={selectedDir}
              onChange={(e) => setSelectedDir(e.target.value)}
              className="max-w-full rounded-lg border border-hairline bg-panel px-2.5 py-1.5 font-mono text-[11.5px] text-mute outline-none focus:border-ember-line/60"
            >
              <option value="">all projects</option>
              {data.dirs.map(({ dir, count }) => (
                <option key={dir} value={dir}>
                  {dir} · {count}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* body */}
      {error ? (
        <div className="rounded-lg border border-err/30 bg-err/5 px-4 py-6 text-center">
          <p className="font-sans text-[14px] text-err">Couldn&apos;t read the session store.</p>
          <p className="mt-2 font-mono text-[11.5px] text-mute">
            {error} — check that the directory exists and is readable.
          </p>
          <p className="mt-1 font-mono text-[11px] text-faint">
            Set PI_SESSIONS_DIR to point at a different session folder.
          </p>
        </div>
      ) : !data ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {[...Array(6)].map((_, i) => (
            <div key={i} className="animate-pulse rounded-lg bg-raise/70" style={{ height: i % 2 ? 58 : 74 }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-hairline py-20 text-center">
          <p className="font-serif text-[16px] italic text-mute">
            {data.sessions.length === 0 ? "No sessions here yet." : "Nothing matches that."}
          </p>
          <p className="mt-2 font-mono text-[11.5px] text-faint">{data.sessionDir}</p>
          <p className="mt-1 font-sans text-[13px] text-faint">
            {data.sessions.length === 0
              ? "Sessions appear automatically as you use pi. Every conversation — including its reasoning — lands here as a JSONL file."
              : "Try a different search, model, or project."}
          </p>
          {data.sessions.length === 0 && (
            <p className="mt-4">
              <Link
                href="/demo"
                className="font-mono text-[11.5px] text-ember-dim transition-colors hover:text-ember"
              >
                new here? try the sample session →
              </Link>
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col">
          {groups.map(([dir, sessions]) => (
            <section key={dir} className="mb-6">
              <h2 className="mb-1 flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
                {dir}
                <span className="text-ember-line/70">· {sessions.length}</span>
                <CopyPromptButton
                  label="⧉ copy project prompt"
                  title="Copy a prompt that hands this project's sessions to another agent session"
                  getPrompt={() => projectPrompt(window.location.origin, dir)}
                  className="ml-auto rounded border border-hairline bg-panel/60 px-2 py-0.5 font-mono text-[9.5px] text-faint transition-colors hover:text-mute"
                />
              </h2>
              {sessions.map((s) => (
                <SessionRow key={s.relPath} s={s} />
              ))}
            </section>
          ))}
        </div>
      )}

      <div className="mt-16 flex flex-col items-center gap-2">
        <CopyPromptButton
          label="⧉ copy archive prompt"
          title="Copy a prompt that hands your whole archive to another agent session"
          getPrompt={() => overviewPrompt(window.location.origin)}
        />
        <CopyPromptButton
          label="⧉ copy skill draft"
          title="Distill a cross-session SKILL.md — patterns that recur across your archive"
          getPrompt={() => archiveSkillPrompt(window.location.origin)}
        />
        <CopyPromptButton
          label="⧉ copy prompt review"
          title="Sample your archive and review your prompts against what the thinking had to guess"
          getPrompt={() => promptReviewPrompt(window.location.origin)}
        />
        <CopyPromptButton
          label="⧉ copy synthesis prompt"
          title="Synthesize the saved distillation corpus into per-project playbooks"
          getPrompt={() => distillSynthesisPrompt(window.location.origin)}
        />
      </div>

      <footer className="mt-4 text-center font-mono text-[10px] text-faint">
        thinking view · read-only — it never writes to your session files ·{" "}
        {data?.sessionDir ?? "~/.pi/agent/sessions"}
      </footer>
    </main>
  );
}
