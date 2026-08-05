/**
 * Serialize the demo fixture into pi's on-disk JSONL format so the app can
 * be tried without a pi installation (`npm run sample`, then point
 * PI_SESSIONS_DIR at the generated folder). The same serializer backs the
 * round-trip parity test, which keeps buildDemoSession and parseSession in
 * lockstep. Client-safe (no Node builtins) except for the import of the
 * fixture itself.
 */
import { buildDemoSession } from "./demo.ts";
import type { ParsedEntry } from "./sessions.ts";

/** One fixture entry as a pi JSONL line (fields the parser actually reads). */
export function entryToPiJsonl(e: ParsedEntry): string {
  const base: Record<string, unknown> = {
    type: e.kind,
    id: e.id,
    parentId: e.parentId,
    timestamp: e.timestamp,
  };
  switch (e.kind) {
    case "message": {
      const content: unknown[] = [];
      if (e.thinking) content.push({ type: "thinking", thinking: e.thinking });
      if (e.text) content.push({ type: "text", text: e.text });
      for (const t of e.toolCalls ?? []) {
        content.push({ type: "toolCall", id: t.id, name: t.name, arguments: t.arguments });
      }
      const m: Record<string, unknown> = { role: e.role, content };
      if (e.role === "assistant") {
        m.model = e.model;
        m.provider = e.provider;
        m.usage = e.usage;
        m.stopReason = e.stopReason;
      }
      if (e.role === "toolResult") {
        m.toolCallId = e.toolCallId;
        m.toolName = e.toolName;
        m.isError = e.isError;
      }
      base.message = m;
      break;
    }
    case "model_change":
      base.modelId = e.modelId;
      base.provider = e.provider;
      break;
    case "thinking_level_change":
      base.thinkingLevel = e.thinkingLevel;
      break;
    case "compaction":
      base.summary = e.summary;
      base.tokensBefore = e.tokensBefore;
      base.usage = e.usage;
      break;
    case "branch_summary":
      base.summary = e.summary;
      base.fromId = e.fromId;
      base.usage = e.usage;
      break;
    case "label":
      base.label = e.label;
      base.targetId = e.targetId;
      break;
    case "session_info":
      base.name = e.name;
      break;
    default:
      break;
  }
  return JSON.stringify(base);
}

/** The demo session as a complete pi session file (header + entries). */
export function demoSessionJsonl(): string {
  const demo = buildDemoSession();
  const entries = demo.entries;
  const lines = [
    JSON.stringify({
      type: "session",
      version: 3,
      id: "demo-session",
      timestamp: entries[0].timestamp,
      cwd: demo.cwd,
    }),
    ...entries.map(entryToPiJsonl),
  ];
  return lines.join("\n") + "\n";
}
