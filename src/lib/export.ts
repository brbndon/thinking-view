/**
 * Export a session — or just its reasoning — as Markdown, for reading,
 * sharing, searching, and auditing offline. Pure string builder (client-safe;
 * the download helper is DOM-only and called from client components).
 */
import type { ParsedEntry, ParsedSession } from "./sessions";
import { fmtCost, fmtDate, fmtTokens } from "./format.ts";
import { isEntryVisible } from "./filter.ts";

/** A title safe to put on an ATX heading line: no line breaks, no trailing
 *  heading marks — user-controlled text must not restructure the document. */
function headingTitle(session: ParsedSession): string {
  return (
    (session.name ?? session.firstPrompt ?? "(untitled session)")
      .replace(/\s*\n+\s*/g, " ")
      .replace(/#+\s*$/, "")
      .trim() || "(untitled session)"
  );
}

function sessionHeader(session: ParsedSession): string[] {
  return [
    `# ${headingTitle(session)}`,
    "",
    `- **project** \`${session.cwd}\``,
    `- **models** ${session.models.join(", ") || "(none recorded)"}`,
    `- **started** ${session.createdAt} · **last activity** ${session.updatedAt}`,
    `- **stats** ${session.messageCount} messages · ${fmtTokens(session.tokensIn)}→${fmtTokens(session.tokensOut)} tokens · ${fmtCost(session.cost)}`,
    "",
  ];
}

/** Choose a code fence the content cannot close early: if the content itself
 *  contains a ``` run (common in reasoning and tool output), the fence grows
 *  to four or more backticks so the document stays structurally intact. */
function fenceFor(content: string): string {
  let fence = "```";
  while (content.includes(fence)) fence += "`";
  return fence;
}

function entryMarkdown(e: ParsedEntry, i: number): string[] {
  const out: string[] = [];
  const time = e.timestamp ? ` · ${fmtDate(e.timestamp)}` : "";
  const head = `## ${i}. `;

  switch (e.kind) {
    case "message":
      if (e.role === "user") {
        out.push(`${head}Prompt${time}`, "", e.text || "…", "");
      } else if (e.role === "assistant") {
        out.push(`${head}Assistant — ${e.model ?? "unknown"}${time}`, "");
        if (e.thinking) {
          const f = fenceFor(e.thinking);
          out.push("### Reasoning", "", f, e.thinking, f, "");
        }
        if (e.text) out.push("### Answer", "", e.text, "");
        if (e.toolCalls?.length) {
          out.push("### Tools", "");
          for (const t of e.toolCalls) {
            const args = JSON.stringify(t.arguments ?? {}, null, 2);
            const f = fenceFor(args);
            out.push(
              `- \`${t.name}\` \`${t.id}\``,
              `  ${f}json`,
              `  ${args.replace(/\n/g, "\n  ")}`,
              `  ${f}`,
            );
          }
          out.push("");
        }
      } else if (e.role === "toolResult" || e.role === "bashExecution") {
        const label =
          e.role === "bashExecution"
            ? `bash ${e.command ?? ""}`
            : `tool · ${e.toolName ?? "unknown"}`;
        const ok =
          e.isError !== true && (e.exitCode === undefined || e.exitCode === 0);
        out.push(
          `${head}${label}${time}`,
          "",
          ok ? "_ok_" : `_failed — ${e.exitCode !== undefined ? `exit ${e.exitCode}` : "error"}_`,
        );
        const body = e.output ?? e.text;
        if (body) {
          const f = fenceFor(body);
          out.push("", f, body, f);
        }
        out.push("");
      }
      break;
    case "model_change":
      out.push(
        `${head}Model switched${time}`,
        "",
        `_pi changed which model was answering — now ${e.modelId ?? "?"}._`,
        "",
      );
      break;
    case "thinking_level_change":
      out.push(`${head}Thinking level${time}`, "", `_thinking · ${e.thinkingLevel}_`, "");
      break;
    case "compaction":
      out.push(`${head}Context compacted${time}`, "");
      if (e.tokensBefore) out.push(`_${fmtTokens(e.tokensBefore)} tokens folded into a summary._`, "");
      if (e.summary) {
        const f = fenceFor(e.summary);
        out.push(f, e.summary, f, "");
      }
      break;
    case "branch_summary":
      out.push(`${head}Branch left behind${time}`, "");
      if (e.summary) {
        const f = fenceFor(e.summary);
        out.push(f, e.summary, f, "");
      }
      break;
    case "custom_message":
      if (e.display === false) break;
      out.push(`${head}Note${time}`, "", e.text || "…", "");
      break;
    case "label":
      if (e.label) out.push(`${head}Label: ${e.label}${time}`, "");
      break;
    default:
      break;
  }
  return out;
}

/** Branch-aware "prompt that preceded this entry": the nearest user message
 *  with text up the parent chain. Memoized per id, so resolving a whole
 *  parent-before-child file costs one pass. Cycle-guarded like computeTree. */
function buildPromptIndex(entries: ParsedEntry[]): Map<string, string | null> {
  const byId = new Map(entries.map((x) => [x.id, x]));
  const out = new Map<string, string | null>();
  const resolve = (id: string | null | undefined): string | null => {
    if (id == null) return null;
    const cached = out.get(id);
    if (cached !== undefined) return cached;
    let cur = byId.get(id);
    let steps = 0;
    while (cur && steps <= byId.size) {
      steps++;
      if (cur.kind === "message" && cur.role === "user" && cur.text) {
        out.set(id, cur.text);
        return cur.text;
      }
      const mid = out.get(cur.id);
      if (mid !== undefined) {
        out.set(id, mid);
        return mid;
      }
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    out.set(id, null);
    return null;
  };
  for (const e of entries) resolve(e.id);
  return out;
}

/**
 * Build the Markdown export. `thinkingOnly` produces a reasoning trace
 * (each reasoning block with the prompt that preceded it as context, plus
 * model markers); otherwise the full conversation including tool calls.
 * `all` controls whether abandoned branches are included, matching the
 * on-screen "main branch / all entries" filter.
 */
export function buildSessionMarkdown(
  session: ParsedSession,
  opts: { all: boolean; thinkingOnly: boolean },
): string {
  const lines = sessionHeader(session);
  if (opts.thinkingOnly) {
    lines.push(
      "> Thinking trace — every reasoning block, with the prompt that preceded it as context.",
    );
  } else if (session.hasBranches && !opts.all) {
    lines.push(
      "> Main branch only — abandoned branches are summarized in “Branch left behind” markers. Export with “all entries” to include them.",
    );
  }
  lines.push("", "---", "");

  let i = 0;
  // Same branch rule as the on-screen filter — one shared predicate, so
  // the export cannot drift from what the timeline shows.
  const branchRule = { all: opts.all, thinkingOnly: false } as const;
  const prompts = opts.thinkingOnly ? buildPromptIndex(session.entries) : null;

  for (const e of session.entries) {
    if (!isEntryVisible(e, branchRule)) continue;

    if (e.kind === "message" && e.role === "user") {
      if (!opts.thinkingOnly) {
        i++;
        lines.push(...entryMarkdown(e, i));
      }
      continue;
    }

    if (opts.thinkingOnly) {
      if (!isEntryVisible(e, { all: true, thinkingOnly: true })) continue;
      i++;
      if (e.kind === "message") {
        const time = e.timestamp ? ` · ${fmtDate(e.timestamp)}` : "";
        lines.push(`## ${i}. Reasoning — ${e.model ?? "unknown"}${time}`, "");
        const prompt = prompts?.get(e.id) ?? null;
        if (prompt) {
          lines.push(
            "> Prompt:",
            ">",
            ...prompt.split("\n").map((l) => `> ${l}`),
            "",
          );
        }
        const thinking = e.thinking ?? "";
        const f = fenceFor(thinking);
        lines.push(f, thinking, f, "");
      } else {
        lines.push(...entryMarkdown(e, i));
      }
    } else {
      i++;
      lines.push(...entryMarkdown(e, i));
    }
  }

  if (i === 0) lines.push("_Nothing to export in this view._", "");
  return lines.join("\n");
}

/** "Add a dark mode toggle" → "add-a-dark-mode-toggle" */
export function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "session";
}

/** Download a text file from the browser (client-only). */
export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
