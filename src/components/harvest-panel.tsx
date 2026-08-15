"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { HarvestButton } from "./harvest-button";
import { HARVEST_VARIANT, type SessionPromptInput } from "@/lib/prompts";
import { linkifySegments } from "@/lib/citations";
import { entryAnchorId } from "@/lib/filter";

interface ListItem {
  id: string;
  variant: string;
  createdAt: string;
}

interface Detail {
  id: string;
  text: string;
  variant: string;
  model?: string;
  createdAt: string;
  citation: { found: { id: string; count: number }[]; foundCount: number; unknown: { id: string; count: number }[]; unknownCount: number } | null;
  entryIds: string[];
}

type Phase = "none" | "waiting" | "saved";

export function HarvestPanel({
  sessionId,
  input,
  waitNonce,
}: {
  sessionId: string;
  input: SessionPromptInput;
  waitNonce?: number;
}) {
  const [phase, setPhase] = useState<Phase>("none");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [paste, setPaste] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  /** Harvest id shown when waiting started; poll ignores this id until a newer one appears. */
  const waitIgnoreIdRef = useRef<string | null>(null);
  const detailRef = useRef(detail);
  detailRef.current = detail;

  const loadLatest = useCallback(async (opts?: { ignoreId?: string | null }): Promise<boolean> => {
    const res = await fetch(`/api/distills?sessionId=${encodeURIComponent(sessionId)}`);
    if (!res.ok) return false;
    const { distills } = (await res.json()) as { distills: ListItem[] };
    const hit = distills.find((d) => d.variant === HARVEST_VARIANT);
    if (!hit) {
      if (opts === undefined) {
        setPhase("none");
        setDetail(null);
      }
      return false;
    }
    if (opts?.ignoreId != null && hit.id === opts.ignoreId) return false;
    const full = await fetch(`/api/distills/${encodeURIComponent(hit.id)}`);
    if (!full.ok) return false;
    setDetail((await full.json()) as Detail);
    setPhase("saved");
    return true;
  }, [sessionId]);

  const enterWaiting = useCallback(() => {
    waitIgnoreIdRef.current = detailRef.current?.id ?? null;
    setPhase("waiting");
    setPasteOpen(true);
  }, []);

  useEffect(() => {
    void loadLatest();
  }, [loadLatest]);

  useEffect(() => {
    if (waitNonce == null || waitNonce <= 0) return;
    enterWaiting();
  }, [waitNonce, enterWaiting]);

  useEffect(() => {
    if (phase !== "waiting") return;
    const started = Date.now();
    const ignoreId = waitIgnoreIdRef.current;
    const iv = window.setInterval(() => {
      if (Date.now() - started >= 90_000) {
        setPhase("none");
        return;
      }
      void loadLatest({ ignoreId });
    }, 2000);
    return () => window.clearInterval(iv);
  }, [phase, loadLatest]);

  const savePaste = async () => {
    const text = paste.trim();
    if (!text) return;
    setSaving(true);
    try {
      const res = await fetch("/api/distills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, variant: HARVEST_VARIANT, text }),
      });
      if (!res.ok) throw new Error("save failed");
      setPaste("");
      await loadLatest();
    } catch {
      setMsg("save failed");
      window.setTimeout(() => setMsg(null), 3000);
    } finally {
      setSaving(false);
    }
  };

  const segments = useMemo(
    () => (detail ? linkifySegments(detail.text, (detail.citation?.found ?? []).map((h) => h.id)) : []),
    [detail],
  );
  const entryHref = (eid: string) => `#${entryAnchorId(eid)}`;

  return (
    <section className="tv-surface mb-10 rounded-2xl px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">harvest</h2>
        {phase !== "saved" && (
          <HarvestButton
            input={input}
            onCopied={enterWaiting}
          />
        )}
        <button
          type="button"
          onClick={() => setPasteOpen((v) => !v)}
          className="font-mono text-[10.5px] text-faint hover:text-mute"
        >
          {pasteOpen ? "hide paste" : "paste fallback"}
        </button>
        <Link href="/distills" className="ml-auto font-mono text-[10.5px] text-faint hover:text-mute">
          corpus →
        </Link>
      </div>

      {phase === "none" && (
        <p className="mt-2 font-sans text-[13px] text-mute">
          Harvest scores delivery against the request and, if the session earned it, drafts a SKILL.md. Paste the prompt into a local agent; it posts the report back here.
        </p>
      )}
      {phase === "waiting" && (
        <p className="mt-2 font-mono text-[11px] text-ember-dim">waiting for the local agent to POST the harvest…</p>
      )}
      {phase === "saved" && detail && (
        <div className="mt-3">
          <p className="font-mono text-[10.5px] text-faint">
            {detail.variant}
            {detail.model ? ` · ${detail.model}` : ""} · {detail.createdAt}
          </p>
          {detail.citation && (
            <p className="mt-1 font-mono text-[10.5px]">
              <span className="text-ok">✓ {detail.citation.foundCount}</span>
              {detail.citation.unknownCount > 0 && (
                <span className="text-err"> · ✗ {detail.citation.unknownCount}</span>
              )}
            </p>
          )}
          <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded border border-hairline bg-raise px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-inktext">
            {segments.map((s, i) =>
              s.entryId ? (
                <a key={i} href={entryHref(s.entryId)} className="text-ember hover:underline">
                  {s.text}
                </a>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </pre>
        </div>
      )}

      {pasteOpen && (
        <div className="mt-3">
          <textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            rows={6}
            placeholder="Paste the agent’s harvest report if the POST did not land…"
            className="w-full resize-y rounded border border-hairline bg-raise px-2.5 py-2 font-mono text-[11.5px] text-inktext"
          />
          <button
            type="button"
            onClick={() => void savePaste()}
            disabled={saving || !paste.trim()}
            className="mt-2 rounded border border-hairline px-3 py-1 font-mono text-[11px] text-mute disabled:text-faint"
          >
            {saving ? "saving…" : "save harvest"}
          </button>
          {msg && <span className="ml-2 font-mono text-[10.5px] text-err">{msg}</span>}
        </div>
      )}
    </section>
  );
}
