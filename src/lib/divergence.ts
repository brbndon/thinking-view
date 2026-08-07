/**
 * Divergence map: every abandoned branch in a session — where it forked,
 * how big it was, and whether it was cleanly eliminated (a branch_summary
 * closes it) or silently starved (never resolved). Pure and client-safe.
 *
 * Entries must already carry tree metadata (depth/onMain, e.g. from
 * computeTree) — the main branch is the reference path.
 *
 * Real pi semantics for branch_summary (session-manager / agent-session):
 * - parentId and fromId are the *navigation target* (new leaf / fork point),
 *   never the abandoned branch root.
 * - The summary is appended immediately after the abandoned leaf in file order
 *   (nothing can be appended between them: pi blocks interaction while the
 *   summary is generated).
 * So hasSummary is true exactly when the entry preceding a summary in file
 * order sits inside the abandoned subtree — including the navigate-to-root
 * case (fromId "root"), whose summary likewise follows the abandoned leaf.
 * fromId is deliberately NOT compared against the fork: a later navigation
 * back to the same fork with a summary closes only the path just abandoned,
 * not a sibling branch that was earlier starved without a summary.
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
  /** a branch_summary explicitly closes this branch */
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
  // file order — the entry before a branch_summary is the abandoned leaf
  const indexById = new Map(entries.map((e, i) => [e.id, i]));
  const summaries = entries.filter((e) => e.kind === "branch_summary");

  const out: Divergence[] = [];
  for (const root of entries) {
    if (root.onMain) continue;
    const parent = root.parentId ? byId.get(root.parentId) : undefined;
    if (parent && !parent.onMain) continue; // inside an already-listed branch

    // collect the whole subtree (visited set: duplicate ids can self-cycle)
    const subtree: ParsedEntry[] = [];
    const visited = new Set<string>();
    const stack = [root];
    while (stack.length) {
      const cur = stack.pop() as ParsedEntry;
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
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

    const ids = visited;
    const forkId = root.parentId ?? "";
    // A summary closes this branch iff the entry immediately before it in file
    // order is inside the abandoned subtree — real pi always appends the
    // summary right after the abandoned leaf. fromId is not consulted: it is
    // the navigation target, and a later summary navigated to the same fork
    // describes only the path just abandoned, not this (possibly starved)
    // sibling branch.
    const hasSummary = summaries.some((s) => {
      const idx = indexById.get(s.id);
      if (idx !== undefined && idx > 0 && ids.has(entries[idx - 1].id)) {
        return true;
      }
      return false;
    });

    out.push({
      rootId: root.id,
      forkId,
      entries: subtree.length,
      chars,
      hasSummary,
      firstThinking,
      toolNames: [...toolNames].slice(0, 4),
    });
  }
  return out;
}
