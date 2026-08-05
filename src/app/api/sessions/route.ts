import { NextResponse } from "next/server";
import { listSessions, SESSION_DIR } from "@/lib/sessions";
import { aggregateFailureSignatures } from "@/lib/signatures";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessions = await listSessions();

  const modelCounts = new Map<string, number>();
  const dirCounts = new Map<string, number>();
  for (const s of sessions) {
    for (const m of s.models) modelCounts.set(m, (modelCounts.get(m) ?? 0) + 1);
    const dir = s.cwd || "(unknown)";
    dirCounts.set(dir, (dirCounts.get(dir) ?? 0) + 1);
  }

  return NextResponse.json({
    sessionDir: SESSION_DIR,
    sessions,
    models: [...modelCounts.entries()]
      .map(([model, count]) => ({ model, count }))
      .sort((a, b) => b.count - a.count),
    dirs: [...dirCounts.entries()]
      .map(([dir, count]) => ({ dir, count }))
      .sort((a, b) => b.count - a.count),
    totals: sessions.reduce(
      (acc, s) => ({
        sessions: acc.sessions + 1,
        tokens: acc.tokens + s.tokensIn + s.tokensOut,
        cost: acc.cost + s.cost,
        thinkingChars: acc.thinkingChars + s.thinkingChars,
      }),
      { sessions: 0, tokens: 0, cost: 0, thinkingChars: 0 },
    ),
    failureSignatures: aggregateFailureSignatures(sessions),
  });
}
