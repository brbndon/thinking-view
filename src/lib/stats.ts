/**
 * Aggregate entry-derived stats (counts, tokens, signatures). Pure and
 * client-safe (no Node builtins) — shared by the server parser, `?until=`
 * freezes, and the demo fixture so no surface can drift from the parser.
 */
import { computeFailureSignatures, type FailureSignatures } from "./signatures.ts";
import { scoreProcess, type ProcessScore } from "./process.ts";
import type { ParsedEntry } from "./sessions.ts";

export interface EntryStats {
  models: string[];
  providers: string[];
  messageCount: number;
  assistantCount: number;
  toolCallCount: number;
  thinkingBlocks: number;
  thinkingChars: number;
  responseChars: number;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  firstPrompt?: string;
  name?: string;
  hasBranches: boolean;
  signatures: FailureSignatures;
  process: ProcessScore;
  createdAt: string;
  updatedAt: string;
}

export function computeEntryStats(entries: ParsedEntry[]): EntryStats {
  const models = new Set<string>();
  const providers = new Set<string>();
  let messageCount = 0;
  let assistantCount = 0;
  let toolCallCount = 0;
  let thinkingBlocks = 0;
  let thinkingChars = 0;
  let responseChars = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let cost = 0;
  let firstPrompt: string | undefined;
  let name: string | undefined;

  for (const e of entries) {
    if (e.kind === "message" && e.role) messageCount++;
    if (e.role === "assistant") {
      assistantCount++;
      if (e.model) models.add(e.model);
      if (e.provider) providers.add(e.provider);
      if (e.usage) {
        tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
        tokensOut += e.usage.output ?? 0;
        cost += e.usage.cost?.total ?? 0;
      }
      if (e.thinking) {
        thinkingBlocks++;
        thinkingChars += e.thinking.length;
      }
      if (e.text) responseChars += e.text.length;
    }
    if (e.role === "toolResult" && e.usage) {
      tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      tokensOut += e.usage.output ?? 0;
      cost += e.usage.cost?.total ?? 0;
    }
    // compactions and branch summaries are LLM-generated; pi counts their
    // usage in session totals (docs: "included in session token and cost totals")
    if ((e.kind === "compaction" || e.kind === "branch_summary") && e.usage) {
      tokensIn += e.usage.input + (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      tokensOut += e.usage.output ?? 0;
      cost += e.usage.cost?.total ?? 0;
    }
    if (e.toolCalls?.length) toolCallCount += e.toolCalls.length;
    if (e.kind === "model_change" && e.modelId) models.add(e.modelId);
    if (e.role === "user" && e.text && firstPrompt === undefined) {
      firstPrompt = e.text.slice(0, 400);
    }
    if (e.kind === "session_info" && e.name) name = e.name;
  }

  const first = entries[0]?.timestamp ?? "";
  const last = entries.length ? entries[entries.length - 1].timestamp : first;

  const signatures = computeFailureSignatures(entries);
  return {
    models: [...models],
    providers: [...providers],
    messageCount,
    assistantCount,
    toolCallCount,
    thinkingBlocks,
    thinkingChars,
    responseChars,
    tokensIn,
    tokensOut,
    cost,
    firstPrompt,
    name,
    hasBranches: entries.some((x) => !x.onMain),
    signatures,
    process: scoreProcess(signatures),
    createdAt: first,
    updatedAt: last,
  };
}
