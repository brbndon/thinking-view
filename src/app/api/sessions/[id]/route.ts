import { NextResponse } from "next/server";
import { decodeSessionId } from "@/lib/ids";
import { getSession, resolveSessionPath } from "@/lib/sessions";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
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
  return NextResponse.json(session);
}
