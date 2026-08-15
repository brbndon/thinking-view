"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Wordmark } from "@/components/ui";
import {
  SESSION_PROMPT_VARIANTS,
  duelAdjudicationPrompt,
  distillSynthesisPrompt,
  sessionPrompt,
} from "@/lib/prompts";
import { copyText } from "@/lib/copy";
import {
  linkifySegments,
  verifyCitations,
  type CitationCheck,
} from "@/lib/citations";

interface ListSession {
  id: string;
  relPath: string;
  name?: string;
  firstPrompt?: string;
  cwd: string;
}

interface ListDistill {
  id: string;
  sessionId: string;
  relPath: string;
  title: string;
  cwd: string;
  variant: string;
  model?: string;
  createdAt: string;
  chars: number;
  citation: { foundCount: number; unknownCount: number } | null;
}

interface DistillDetail extends ListDistill {
  text: string;
  citation: CitationCheck | null;
  entryIds: string[];
}

const VARIANT_LABELS = Object.values(SESSION_PROMPT_VARIANTS).map((v) => v.label);

function shortTitle(s: ListSession): string {
  const t = s.name ?? s.firstPrompt ?? "(untitled session)";
  const one = t.replace(/\s*\n+\s*/g, " ").trim();
  return one.length > 60 ? one.slice(0, 57) + "…" : one;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function DistillsPage() {
  const [sessions, setSessions] = useState<ListSession[] | null>(null);
  const [distills, setDistills] = useState<ListDistill[]>([]);
  const [error, setError] = useState<string | null>(null);

  // save form
  const [form, setForm] = useState({
    sessionId: "",
    variant: VARIANT_LABELS[0] ?? "Win distillation",
    model: "",
    text: "",
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  // detail
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DistillDetail | null>(null);
  const [deleting, setDeleting] = useState(false);

  // duel
  const [verdictA, setVerdictA] = useState("");
  const [verdictB, setVerdictB] = useState("");

  const loadDistills = async () => {
    try {
      const res = await fetch("/api/distills");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = (await res.json()) as { distills: ListDistill[] };
      setDistills(d.distills);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [sRes, dRes] = await Promise.all([
          fetch("/api/sessions"),
          fetch("/api/distills"),
        ]);
        if (!sRes.ok || !dRes.ok) throw new Error("failed to load");
        const s = (await sRes.json()) as { sessions: ListSession[] };
        const d = (await dRes.json()) as { distills: ListDistill[] };
        if (!alive) return;
        setSessions(s.sessions);
        setDistills(d.distills);
        setForm((f) => ({
          ...f,
          sessionId: f.sessionId || s.sessions[0]?.id || "",
        }));
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const save = async () => {
    if (!form.sessionId || !form.text.trim()) return;
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/distills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: form.sessionId,
          variant: form.variant,
          ...(form.model.trim() ? { model: form.model.trim() } : {}),
          text: form.text,
        }),
      });
      if (!res.ok) {
        const e = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(e?.error ?? `HTTP ${res.status}`);
      }
      setForm((f) => ({ ...f, text: "", model: "" }));
      setSavedMsg("saved to the corpus ✓");
      await loadDistills();
    } catch (err) {
      setSavedMsg(err instanceof Error ? `save failed: ${err.message}` : "save failed");
    } finally {
      setSaving(false);
      window.setTimeout(() => setSavedMsg(null), 4000);
    }
  };

  const openDetail = async (id: string) => {
    setSelectedId(id);
    setDetail(null);
    try {
      const res = await fetch(`/api/distills/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setDetail((await res.json()) as DistillDetail);
    } catch (err) {
      setDetail(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async () => {
    if (!detail || !window.confirm("Remove this distillation from the corpus?")) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/distills/${encodeURIComponent(detail.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSelectedId(null);
      setDetail(null);
      setVerdictA("");
      setVerdictB("");
      await loadDistills();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const copyAdjudication = async () => {
    if (!detail || !verdictA.trim() || !verdictB.trim()) return;
    const p = duelAdjudicationPrompt({
      origin: window.location.origin,
      sessionId: detail.sessionId,
      verdictA,
      verdictB,
    });
    try {
      await copyText(p);
      setSavedMsg("adjudication prompt copied ✓");
    } catch {
      setSavedMsg("copy failed");
    }
    window.setTimeout(() => setSavedMsg(null), 4000);
  };

  const entryLink = (id: string) => `/session/${detail?.sessionId ?? ""}#tv-entry-${id}`;

  const checkA = useMemo(
    () => (verdictA.trim() && detail ? verifyCitations(verdictA, detail.entryIds) : null),
    [verdictA, detail],
  );
  const checkB = useMemo(
    () => (verdictB.trim() && detail ? verifyCitations(verdictB, detail.entryIds) : null),
    [verdictB, detail],
  );
  const duelDiff = useMemo(() => {
    if (!checkA || !checkB) return null;
    const a = new Set(checkA.found.map((h) => h.id));
    const b = new Set(checkB.found.map((h) => h.id));
    return {
      onlyA: [...a].filter((id) => !b.has(id)),
      onlyB: [...b].filter((id) => !a.has(id)),
      both: [...a].filter((id) => b.has(id)),
    };
  }, [checkA, checkB]);

  const segments = useMemo(
    () => (detail ? linkifySegments(detail.text, (detail.citation?.found ?? []).map((h) => h.id)) : []),
    [detail],
  );

  const saveDisabled =
    saving || !form.sessionId || !form.text.trim() || sessions === null;

  return (
    <main className="tv-shell mx-auto w-full max-w-4xl px-5 pb-20 pt-6 sm:px-8">
      <header className="tv-chrome sticky top-0 z-10 -mx-5 flex items-center gap-3 border-b px-5 py-4 sm:-mx-8 sm:px-8">
        <Wordmark />
        <span className="font-mono text-[11px] text-faint">/ distills</span>
        <span className="grow" />
        <Link
          href="/"
          className="rounded border border-hairline bg-panel px-2.5 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-mute"
        >
          ← sessions
        </Link>
        <button
          type="button"
          onClick={async () => {
            try {
              await copyText(distillSynthesisPrompt(window.location.origin));
              setSavedMsg("synthesis prompt copied ✓");
            } catch {
              setSavedMsg("copy failed");
            }
            window.setTimeout(() => setSavedMsg(null), 4000);
          }}
          className="rounded border border-hairline bg-panel px-2.5 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-mute"
          title="Copy a prompt that synthesizes the whole corpus into per-project playbooks"
        >
          ⧉ copy synthesis prompt
        </button>
      </header>

      {error && (
        <p className="mt-3 rounded border border-err/40 bg-panel px-3 py-2 font-mono text-[11px] text-err">
          {error}
        </p>
      )}

      <div className="mt-12 max-w-2xl">
        <p className="tv-eyebrow mb-4 font-mono text-[10px] text-ember-dim">review corpus</p>
        <h1 className="tv-display text-[clamp(2.25rem,6vw,4rem)] font-semibold text-inktext">Distill the signal.</h1>
      </div>
      <p className="mt-5 max-w-2xl text-[14px] leading-relaxed text-mute">
        The distillation corpus: reports saved from third-party agent sessions,
        each pinned to the session it reviewed. Citation checks validate every
        cited entry id against the real session — click any id to jump to that
        reasoning block.
      </p>

      {/* save form */}
      <section className="tv-surface mt-8 rounded-2xl p-5">
        <h2 className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
          save a distillation
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="font-mono text-[10px] text-faint">session</span>
            <select
              value={form.sessionId}
              onChange={(e) => setForm((f) => ({ ...f, sessionId: e.target.value }))}
              className="mt-1 w-full rounded border border-hairline bg-raise px-2 py-1.5 font-mono text-[11px] text-inktext"
            >
              {sessions === null && <option>loading…</option>}
              {sessions?.map((s) => (
                <option key={s.id} value={s.id}>
                  {shortTitle(s)} — {s.cwd}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="font-mono text-[10px] text-faint">variant</span>
            <select
              value={form.variant}
              onChange={(e) => setForm((f) => ({ ...f, variant: e.target.value }))}
              className="mt-1 w-full rounded border border-hairline bg-raise px-2 py-1.5 font-mono text-[11px] text-inktext"
            >
              {VARIANT_LABELS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="font-mono text-[10px] text-faint">reviewer model (optional)</span>
            <input
              value={form.model}
              onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
              placeholder="e.g. claude-sonnet-4"
              className="mt-1 w-full rounded border border-hairline bg-raise px-2 py-1.5 font-mono text-[11px] text-inktext"
            />
          </label>
        </div>
        <label className="mt-3 block">
          <span className="font-mono text-[10px] text-faint">
            the agent&apos;s report — paste it here
          </span>
          <textarea
            value={form.text}
            onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
            rows={8}
            placeholder="Paste the output of the third-party agent session here…"
            className="mt-1 w-full resize-y rounded border border-hairline bg-raise px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-inktext"
          />
        </label>
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={saveDisabled}
            className={`rounded border px-3 py-1 font-mono text-[11px] transition-colors ${
              saveDisabled
                ? "border-hairline bg-panel text-faint"
                : "border-ember-line/60 bg-ember/10 text-ember hover:bg-ember/20"
            }`}
          >
            {saving ? "saving…" : "save to corpus"}
          </button>
          {savedMsg && <span className="font-mono text-[10.5px] text-mute">{savedMsg}</span>}
        </div>
      </section>

      {/* corpus list */}
      <section className="mt-6">
        <h2 className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
          corpus · {distills.length} report{distills.length === 1 ? "" : "s"}
        </h2>
        {distills.length === 0 && (
          <p className="mt-3 font-mono text-[11px] text-faint">
            nothing saved yet — paste a distillation above.
          </p>
        )}
        <ul className="mt-2 space-y-1.5">
          {distills.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => openDetail(d.id)}
                className={`flex w-full items-baseline gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                  selectedId === d.id
                    ? "border-ember-line/60 bg-ember/10"
                    : "border-hairline bg-panel hover:bg-raise"
                }`}
              >
                <span className="shrink-0 font-mono text-[10.5px] text-faint">
                  {fmtDate(d.createdAt).slice(0, 16)}
                </span>
                <span className="min-w-0 grow truncate text-[12px] text-inktext">
                  {d.title || d.relPath}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] text-faint">{d.variant}</span>
                {d.model && (
                  <span className="shrink-0 font-mono text-[10.5px] text-faint">{d.model}</span>
                )}
                <span className="shrink-0 font-mono text-[10.5px]">
                  {d.citation ? (
                    <>
                      <span className="text-ok">✓ {d.citation.foundCount}</span>
                      {d.citation.unknownCount > 0 && (
                        <span className="text-err"> · ✗ {d.citation.unknownCount}</span>
                      )}
                    </>
                  ) : (
                    <span className="text-faint">session gone</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* detail */}
      {selectedId && (
        <section className="tv-surface mt-8 rounded-2xl p-5">
          {!detail ? (
            <p className="font-mono text-[11px] text-faint">loading…</p>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-[13px] text-inktext">{detail.title}</h2>
                <Link
                  href={`/session/${detail.sessionId}`}
                  className="font-mono text-[10.5px] text-ember hover:underline"
                >
                  open session →
                </Link>
              </div>
              <p className="mt-1 font-mono text-[10.5px] text-faint">
                {detail.variant}
                {detail.model ? ` · ${detail.model}` : ""} · {fmtDate(detail.createdAt)} ·{" "}
                {detail.cwd} · {(detail.chars ?? detail.text.length ?? 0).toLocaleString()} chars
              </p>

              {/* citation check */}
              <div className="mt-3 rounded border border-hairline bg-raise p-3">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
                  citation check
                </p>
                {detail.citation === null ? (
                  <p className="mt-1.5 font-mono text-[11px] text-faint">
                    the source session is no longer in the store — citations cannot be
                    verified.
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1 font-mono text-[11px]">
                    <p>
                      <span className="text-ok">
                        {detail.citation.foundCount} cited entry id
                        {detail.citation.foundCount === 1 ? "" : "s"} verified
                      </span>
                    </p>
                    {detail.citation.unknown.length > 0 && (
                      <p className="text-err">
                        {detail.citation.unknownCount} id-shaped token
                        {detail.citation.unknownCount === 1 ? "" : "s"} not in this session:{" "}
                        {detail.citation.unknown.map((h) => h.id).join(", ")}
                      </p>
                    )}
                    {detail.citation.found.length > 0 && (
                      <p className="flex flex-wrap gap-x-2 gap-y-0.5">
                        {detail.citation.found.map((h) => (
                          <a
                            key={h.id}
                            href={entryLink(h.id)}
                            className="text-ember hover:underline"
                            title={`cited ${h.count}× — jump to the entry`}
                          >
                            {h.id}×{h.count}
                          </a>
                        ))}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* report text with deep links */}
              <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded border border-hairline bg-raise px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-inktext">
                {segments.map((s, i) =>
                  s.entryId ? (
                    <a key={i} href={entryLink(s.entryId)} className="text-ember hover:underline">
                      {s.text}
                    </a>
                  ) : (
                    <span key={i}>{s.text}</span>
                  ),
                )}
              </pre>

              {/* duel */}
              <div className="mt-4 rounded border border-hairline bg-raise p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
                    duel — compare two reviewers on this session
                  </p>
                  <span className="grow" />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await copyText(
                          sessionPrompt(
                            {
                              origin: window.location.origin,
                              sessionId: detail.sessionId,
                              title: detail.title,
                              cwd: detail.cwd,
                              models: [],
                              createdAt: detail.createdAt,
                            },
                            "duel",
                          ),
                        );
                        setSavedMsg("duel prompt copied ✓");
                      } catch {
                        setSavedMsg("copy failed");
                      }
                      window.setTimeout(() => setSavedMsg(null), 4000);
                    }}
                    className="rounded border border-hairline bg-panel px-2.5 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-mute"
                    title="Copy the Duel verdict prompt for this session — run it in two agent sessions and paste the verdicts below"
                  >
                    ⧉ copy duel prompt
                  </button>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-mute">
                  Run the “Duel verdict” copy-prompt in two different agent sessions
                  (different models, ideally), paste both verdicts below, and diff their
                  citations — then copy an adjudication prompt for a third agent.
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <textarea
                    value={verdictA}
                    onChange={(e) => setVerdictA(e.target.value)}
                    rows={5}
                    placeholder="reviewer A's verdict…"
                    className="w-full resize-y rounded border border-hairline bg-panel px-2.5 py-2 font-mono text-[11px] leading-relaxed text-inktext"
                  />
                  <textarea
                    value={verdictB}
                    onChange={(e) => setVerdictB(e.target.value)}
                    rows={5}
                    placeholder="reviewer B's verdict…"
                    className="w-full resize-y rounded border border-hairline bg-panel px-2.5 py-2 font-mono text-[11px] leading-relaxed text-inktext"
                  />
                </div>
                {duelDiff && (
                  <div className="mt-2 space-y-0.5 font-mono text-[11px]">
                    <p>
                      A cites {checkA!.foundCount} verified id
                      {checkA!.foundCount === 1 ? "" : "s"}
                      {checkA!.unknownCount > 0 ? ` · ✗ ${checkA!.unknownCount} unknown` : ""} · B
                      cites {checkB!.foundCount} verified id
                      {checkB!.foundCount === 1 ? "" : "s"}
                      {checkB!.unknownCount > 0 ? ` · ✗ ${checkB!.unknownCount} unknown` : ""}
                    </p>
                    {duelDiff.both.length > 0 && (
                      <p>
                        <span className="text-ok">both</span>{" "}
                        {duelDiff.both.map((id) => (
                          <a key={id} href={entryLink(id)} className="text-ember hover:underline">
                            {id}{" "}
                          </a>
                        ))}
                      </p>
                    )}
                    {duelDiff.onlyA.length > 0 && (
                      <p>
                        <span className="text-ember">A only</span>{" "}
                        {duelDiff.onlyA.map((id) => (
                          <a key={id} href={entryLink(id)} className="text-ember hover:underline">
                            {id}{" "}
                          </a>
                        ))}
                      </p>
                    )}
                    {duelDiff.onlyB.length > 0 && (
                      <p>
                        <span className="text-ember">B only</span>{" "}
                        {duelDiff.onlyB.map((id) => (
                          <a key={id} href={entryLink(id)} className="text-ember hover:underline">
                            {id}{" "}
                          </a>
                        ))}
                      </p>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={copyAdjudication}
                  disabled={!verdictA.trim() || !verdictB.trim()}
                  className={`mt-2 rounded border px-3 py-1 font-mono text-[11px] transition-colors ${
                    !verdictA.trim() || !verdictB.trim()
                      ? "border-hairline bg-panel text-faint"
                      : "border-ember-line/60 bg-ember/10 text-ember hover:bg-ember/20"
                  }`}
                >
                  ⧉ copy adjudication prompt
                </button>
              </div>

              <div className="mt-4 flex items-center justify-between">
                <span className="font-mono text-[10px] text-faint">
                  {detail.relPath}
                </span>
                <button
                  type="button"
                  onClick={remove}
                  disabled={deleting}
                  className="rounded border border-err/30 bg-panel px-2.5 py-1 font-mono text-[10.5px] text-err transition-colors hover:bg-err/10"
                >
                  {deleting ? "removing…" : "remove from corpus"}
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
