/**
 * Tree semantics for session entries: depth via the parent chain, and the
 * "main branch" = the path from the final (leaf) entry back to the root.
 * Pure and client-safe (no Node builtins) — used by the server parser and
 * by the live SSE merge path, where delta entries arrive without computed
 * tree metadata.
 */

interface TreeEntry {
  id: string;
  parentId: string | null;
  depth: number;
  onMain: boolean;
}

/** Compute depth/onMain in place for a full entry list. O(n) with a map. */
export function computeTree<T extends TreeEntry>(entries: T[]): T[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const e of entries) {
    let depth = 0;
    let p = e.parentId ? byId.get(e.parentId) : undefined;
    while (p) {
      depth++;
      p = p.parentId ? byId.get(p.parentId) : undefined;
      if (depth > 10_000) break; // corrupt cycle guard
    }
    e.depth = depth;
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
