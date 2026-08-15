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

  // Iterative memoized walk (no recursion: a pathological linear chain must
  // not blow the call stack). Depth of an id = base + number of ancestors
  // until a memoized / root / missing-parent / cycle node is reached.
  const depthOf = (startId: string): number => {
    const cached = depthMemo.get(startId);
    if (cached !== undefined) return cached;
    const path: string[] = [];
    const onPath = new Set<string>();
    let id = startId;
    let base: number;
    let terminalInPath: boolean;
    for (;;) {
      const cachedDepth = depthMemo.get(id);
      if (cachedDepth !== undefined) {
        base = cachedDepth;
        terminalInPath = false; // `id` resolved from memo; not in `path`
        break;
      }
      if (onPath.has(id)) {
        // corrupt cycle: treat like the old walk's depth > CAP break
        base = DEPTH_CAP + 1;
        terminalInPath = false; // `id` was already pushed onto `path`
        break;
      }
      onPath.add(id);
      path.push(id);
      const e = byId.get(id);
      if (!e || !e.parentId || !byId.get(e.parentId)) {
        // root, or missing parent (orphan / SSE fragment)
        base = 0;
        terminalInPath = true;
        break;
      }
      id = e.parentId;
    }
    let d = terminalInPath ? base : base + 1;
    for (let i = path.length - 1; i >= 0; i--) {
      depthMemo.set(path[i], d);
      d += 1;
    }
    return depthMemo.get(startId) ?? 0;
  };

  for (const e of entries) {
    e.depth = depthOf(e.id);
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
