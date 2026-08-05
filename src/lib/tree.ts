/**
 * Tree semantics for session entries: depth via the parent chain, and the
 * "main branch" = the path from the final (leaf) entry back to the root.
 * Pure and client-safe (no Node builtins) — used by the server parser and
 * by the live SSE merge path, where delta entries arrive without computed
 * tree metadata.
 *
 * Depth is O(n): each entry is resolved once via parent-depth memoization
 * (the previous parent-chain walk was O(n²) on linear chains and was paid
 * on every SSE delta).
 */

interface TreeEntry {
  id: string;
  parentId: string | null;
  depth: number;
  onMain: boolean;
}

const DEPTH_CAP = 10_000;

/** Compute depth/onMain in place for a full entry list. O(n) with a map. */
export function computeTree<T extends TreeEntry>(entries: T[]): T[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const depthMemo = new Map<string, number>();

  const depthOf = (id: string, visiting: Set<string>): number => {
    const cached = depthMemo.get(id);
    if (cached !== undefined) return cached;
    // corrupt cycle: treat like the old walk's depth > CAP break
    if (visiting.has(id)) {
      depthMemo.set(id, DEPTH_CAP + 1);
      return DEPTH_CAP + 1;
    }
    const e = byId.get(id);
    if (!e || !e.parentId) {
      depthMemo.set(id, 0);
      return 0;
    }
    const parent = byId.get(e.parentId);
    if (!parent) {
      depthMemo.set(id, 0);
      return 0;
    }
    visiting.add(id);
    const d = depthOf(e.parentId, visiting) + 1;
    visiting.delete(id);
    // cycles surface as depth > DEPTH_CAP (matches prior walk's break point)
    depthMemo.set(id, d);
    return d;
  };

  for (const e of entries) {
    e.depth = depthOf(e.id, new Set());
  }

  const onMain = new Set<string>();
  let cur = entries.length ? entries[entries.length - 1] : undefined;
  // Corrupt cycle guard (same intent as the depth cap above): every
  // iteration adds a NEW id to the set, so revisiting one means the file
  // has a parent cycle (self-loop, A<->B, or duplicate ids) — stop instead
  // of spinning the event loop forever.
  while (cur && !onMain.has(cur.id)) {
    onMain.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  for (const e of entries) e.onMain = onMain.has(e.id);
  return entries;
}
