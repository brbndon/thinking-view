import { NextResponse } from "next/server";
import { decodeSessionId } from "@/lib/ids";
import { freezeSessionAt, getSession, resolveSessionPath } from "@/lib/sessions";
import {
  computeSessionDigest,
  DEFAULT_MAX_THINKING_CHARS,
  type DigestMode,
} from "@/lib/digest";

export const dynamic = "force-dynamic";

const MODES: DigestMode[] = ["digest", "thinking", "signals"];

/**
 * GET /api/distill/<id> — a deterministic distillation digest of a session:
 * the main branch grouped into turns, each pairing the user prompt with the
 * assistant's thinking, answer, tool calls and their outcomes, plus
 * per-turn flags, failure signatures, and the divergence map. The compact
 * feed for distillation prompts — a third-party agent reads this instead of
 * the raw (potentially megabyte) transcript.
 *
 * Query params (all optional):
 * - mode: "digest" (default) | "thinking" (reasoning trace — no tool args or
 *   output excerpts) | "signals" (per-turn flags and counts only)
 * - maxThinkingChars: per-assistant-message cap for thinking text
 *   (default 50_000; 0 = unlimited)
 * - until=<entryId>: freeze the digest at an entry, like /api/sessions
 */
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

  const url = new URL(req.url);

  const modeParam = url.searchParams.get("mode");
  let mode: DigestMode = "digest";
  if (modeParam !== null) {
    if (!MODES.includes(modeParam as DigestMode)) {
      return NextResponse.json(
        { error: "mode must be one of: digest, thinking, signals" },
        { status: 400 },
      );
    }
    mode = modeParam as DigestMode;
  }

  let maxThinkingChars = DEFAULT_MAX_THINKING_CHARS;
  const capParam = url.searchParams.get("maxThinkingChars");
  if (capParam !== null) {
    const n = Number.parseInt(capParam, 10);
    if (!Number.isFinite(n) || n < 0) {
      return NextResponse.json(
        { error: "maxThinkingChars must be a non-negative integer" },
        { status: 400 },
      );
    }
    maxThinkingChars = n;
  }

  const until = url.searchParams.get("until");
  if (until) {
    const frozen = freezeSessionAt(session, until);
    if (!frozen) {
      return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    }
    return NextResponse.json(
      computeSessionDigest(frozen, { mode, maxThinkingChars }),
    );
  }

  return NextResponse.json(
    computeSessionDigest(session, { mode, maxThinkingChars }),
  );
}
