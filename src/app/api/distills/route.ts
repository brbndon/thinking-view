import { NextResponse } from "next/server";
import { decodeSessionId } from "@/lib/ids";
import { getSession, resolveSessionPath } from "@/lib/sessions";
import { listDistills, saveDistill } from "@/lib/distill-store";
import { verifyCitations } from "@/lib/citations";
import { isSameOrigin } from "@/lib/same-origin";

export const dynamic = "force-dynamic";

const MAX_TEXT_CHARS = 1_000_000;

/**
 * GET /api/distills — the distillation corpus: every saved report with its
 * provenance and a citation summary (how many cited entry ids check out
 * against the source session). Newest first. Text bodies are omitted here;
 * fetch /api/distills/<id> for the full report.
 *
 * POST /api/distills — save a distillation report: { sessionId, variant,
 * model?, text }. This is the app's only write surface; it writes to the
 * distill store (DISTILLS_DIR), never to session files.
 */
export async function GET(req: Request) {
  const sessionId = new URL(req.url).searchParams.get("sessionId");
  const wanted = sessionId && sessionId.length > 0 ? sessionId : null;
  const distills = listDistills()
    .filter((d) => (wanted ? d.sessionId === wanted : true))
    .map((d) => {
      let citation: { foundCount: number; unknownCount: number } | null = null;
      const rel = decodeSessionId(d.sessionId);
      if (rel && resolveSessionPath(rel)) {
        const s = getSession(rel);
        if (s) {
          const c = verifyCitations(d.text, s.entries.map((e) => e.id));
          citation = { foundCount: c.foundCount, unknownCount: c.unknownCount };
        }
      }
      return {
        id: d.id,
        sessionId: d.sessionId,
        relPath: d.relPath,
        title: d.title,
        cwd: d.cwd,
        variant: d.variant,
        model: d.model,
        createdAt: d.createdAt,
        chars: d.text.length,
        citation,
      };
    });
  return NextResponse.json({ distills });
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { sessionId, variant, model, text } = (body ?? {}) as Record<string, unknown>;
  if (typeof sessionId !== "string" || typeof text !== "string" || text.trim().length === 0) {
    return NextResponse.json({ error: "sessionId and text are required" }, { status: 400 });
  }
  if (text.length > MAX_TEXT_CHARS) {
    return NextResponse.json({ error: "text too large" }, { status: 400 });
  }
  if (typeof variant !== "string" || variant.trim().length === 0 || variant.length > 80) {
    return NextResponse.json({ error: "variant is required (max 80 chars)" }, { status: 400 });
  }
  const rel = decodeSessionId(sessionId);
  if (!rel || !resolveSessionPath(rel)) {
    return NextResponse.json({ error: "Unknown session" }, { status: 400 });
  }
  const s = getSession(rel);
  if (!s) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  const d = saveDistill({
    sessionId,
    relPath: rel,
    title: s.name ?? s.firstPrompt ?? "(untitled session)",
    cwd: s.cwd,
    variant: variant.trim(),
    ...(typeof model === "string" && model.trim()
      ? { model: model.trim().slice(0, 120) }
      : {}),
    text,
  });
  return NextResponse.json({ id: d.id }, { status: 201 });
}
