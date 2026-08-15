import { NextResponse } from "next/server";
import { decodeSessionId } from "@/lib/ids";
import { freezeSessionAt, getSession, resolveSessionPath } from "@/lib/sessions";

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
  // there, the main branch is recomputed from the cut, and stats/signatures
  // are recomputed over the frozen prefix so agents never see the future.
  // Entries are cloned so the cached session's tree metadata is never mutated.
  const until = new URL(req.url).searchParams.get("until");
  if (until) {
    const frozen = freezeSessionAt(session, until);
    if (!frozen) {
      return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    }
    return NextResponse.json(frozen);
  }

  return NextResponse.json(session);
}
