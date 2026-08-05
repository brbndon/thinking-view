import { NextResponse } from "next/server";
import { decodeSessionId } from "@/lib/ids";
import { getSession, resolveSessionPath } from "@/lib/sessions";
import { computeTree } from "@/lib/tree";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const rel = decodeSessionId(id);
  if (!rel || !resolveSessionPath(rel)) {
    return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
  }
  const session = getSession(rel);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  // ?until=<entryId> freezes the transcript at an entry: the response ends
  // there and the main branch is recomputed from the cut, so agents can
  // reason about a past moment without seeing the future. Entries are
  // cloned so the cached session's tree metadata is never mutated.
  const until = new URL(req.url).searchParams.get("until");
  if (until) {
    const idx = session.entries.findIndex((e) => e.id === until);
    if (idx === -1) {
      return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    }
    const entries = computeTree(
      session.entries.slice(0, idx + 1).map((e) => ({ ...e })),
    );
    return NextResponse.json({ ...session, entries });
  }

  return NextResponse.json(session);
}
