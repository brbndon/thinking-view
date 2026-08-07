import { NextResponse } from "next/server";
import { decodeSessionId } from "@/lib/ids";
import { getSession, resolveSessionPath } from "@/lib/sessions";
import { deleteDistill, getDistill } from "@/lib/distill-store";
import { verifyCitations } from "@/lib/citations";
import { isSameOrigin } from "@/lib/same-origin";

export const dynamic = "force-dynamic";

/**
 * GET /api/distills/<id> — one saved distillation with the full citation
 * check against its source session (which entry ids cited are real, which
 * id-shaped tokens are not) and the session's entry ids for client-side
 * deep-linking and duel comparisons.
 *
 * DELETE /api/distills/<id> — remove one saved distillation from the
 * corpus (the distill store only; session files are never touched).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const d = getDistill(id);
  if (!d) {
    return NextResponse.json({ error: "Distillation not found" }, { status: 404 });
  }
  let citation = null;
  let entryIds: string[] = [];
  const rel = decodeSessionId(d.sessionId);
  if (rel && resolveSessionPath(rel)) {
    const s = getSession(rel);
    if (s) {
      entryIds = s.entries.map((e) => e.id);
      citation = verifyCitations(d.text, entryIds);
    }
  }
  return NextResponse.json({ ...d, chars: d.text.length, citation, entryIds });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const { id } = await params;
  if (!getDistill(id)) {
    return NextResponse.json({ error: "Distillation not found" }, { status: 404 });
  }
  deleteDistill(id);
  return NextResponse.json({ ok: true });
}
