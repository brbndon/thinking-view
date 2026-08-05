/**
 * Divergence map: every abandoned branch in a session — where it forked,
 * how big it was, and whether it was cleanly eliminated (a branch_summary
 * names it) or silently starved (never resolved). Pure and client-safe.
 *
 * Entries must already carry tree metadata (depth/onMain, e.g. from
 * computeTree) — the main branch is the reference path.
 */
import type { ParsedEntry } from "./sessions.ts";

export interface Divergence {
  /** first entry of the abandoned branch (the fork's child) */
  rootId: string;
  /** entry the branch diverged from (on the main branch); "" when the branch has no parent */
  forkId: string;
  /** entries in the branch subtree */
  entries: number;
  /** text + thinking + output chars in the branch */
  chars: number;
  /** a branch_summary explicitly closes this branch (fromId, or parented inside it) */
  hasSummary: boolean;
  /** first line of the branch's first reasoning block */
  firstThinking?: string;
  /** distinct tools used in the branch, capped at 4 */
  toolNames: string[];
}

export function computeDivergences(entries: ParsedEntry[]): Divergence[] {
  if (entries.length === 0) return [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const children = new Map<string, ParsedEntry[]>();
  for (const e of entries) {
    const key = e.parentId ?? "";
    const arr = children.get(key);
    if (arr) arr.push(e);
    else children.set(key, [e]);
  }
  const summaries = entries.filter((e) => e.kind === "branch_summary");

  const out: Divergence[] = [];
  for (const root of entries) {
    if (root.onMain) continue;
    const parent = root.parentId ? byId.get(root.parentId) : undefined;
    if (parent && !parent.onMain) continue; // inside an already-listed branch

    // collect the whole subtree (iterative walk — depth caps are computeTree's job)
    const subtree: ParsedEntry[] = [];
    const stack = [root];
    while (stack.length) {
      const cur = stack.pop() as ParsedEntry;
      subtree.push(cur);
      const kids = children.get(cur.id);
      if (kids) for (const k of kids) stack.push(k);
    }

    let contentful = false;
    let chars = 0;
    let firstThinking: string | undefined;
    const toolNames = new Set<string>();
    for (const e of subtree) {
      const t = e.text ?? "";
      const th = e.thinking ?? "";
      const o = e.output ?? "";
      chars += t.length + th.length + o.length;
      if (t || th || o) contentful = true;
      if (e.toolCalls) for (const c of e.toolCalls) toolNames.add(c.name);
      if (!firstThinking && th) firstThinking = th.split("\n")[0].slice(0, 120);
    }
    if (!contentful) continue; // marker-only subtrees (e.g. session_info) are not branches

    const ids = new Set(subtree.map((e) => e.id));
    const hasSummary = summaries.some(
      (s) =>
        (s.fromId !== undefined && s.fromId === root.id) ||
        (s.parentId != null && (s.parentId === root.id || ids.has(s.parentId))),
    );

    out.push({
      rootId: root.id,
      forkId: root.parentId ?? "",
      entries: subtree.length,
      chars,
      hasSummary,
      firstThinking,
      toolNames: [...toolNames].slice(0, 4),
    });
  }
  return out;
}
