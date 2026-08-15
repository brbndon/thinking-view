/**
 * Save-states: user bookmarks on session entries, stored in the browser
 * (localStorage). Thinking View is read-only by design — this is the one
 * user-owned note layer, per browser, and it never touches session files.
 *
 * Storage is injectable so node tests can use a fake; every function
 * degrades to a safe no-op when storage is missing or blocked.
 */
export interface SaveState {
  /** route session id (base64url of the rel path) */
  sessionId: string;
  entryId: string;
  createdAt: string;
}

export const SAVE_STATES_KEY = "thinking-view.save-states.v1";

export type SaveStateStorage = Pick<Storage, "getItem" | "setItem">;

function parseList(raw: string | null): SaveState[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (x): x is SaveState =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as SaveState).sessionId === "string" &&
        typeof (x as SaveState).entryId === "string" &&
        typeof (x as SaveState).createdAt === "string",
    );
  } catch {
    return [];
  }
}

function all(storage: SaveStateStorage | undefined): SaveState[] {
  if (!storage) return [];
  try {
    return parseList(storage.getItem(SAVE_STATES_KEY));
  } catch {
    return [];
  }
}

function write(storage: SaveStateStorage | undefined, list: SaveState[]): void {
  if (!storage) return;
  try {
    storage.setItem(SAVE_STATES_KEY, JSON.stringify(list));
  } catch {
    // storage full or blocked — save-states are a nicety, never fatal
  }
}

export function saveStatesForSession(
  storage: SaveStateStorage | undefined,
  sessionId: string,
): SaveState[] {
  return all(storage)
    .filter((s) => s.sessionId === sessionId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function addSaveState(
  storage: SaveStateStorage | undefined,
  s: Omit<SaveState, "createdAt">,
): SaveState[] {
  const list = all(storage);
  if (list.some((x) => x.sessionId === s.sessionId && x.entryId === s.entryId)) {
    return saveStatesForSession(storage, s.sessionId);
  }
  write(storage, [...list, { ...s, createdAt: new Date().toISOString() }]);
  return saveStatesForSession(storage, s.sessionId);
}

export function removeSaveState(
  storage: SaveStateStorage | undefined,
  sessionId: string,
  entryId: string,
): SaveState[] {
  write(
    storage,
    all(storage).filter(
      (x) => !(x.sessionId === sessionId && x.entryId === entryId),
    ),
  );
  return saveStatesForSession(storage, sessionId);
}

/**
 * Drop bookmarks that no longer resolve. Callers pass a predicate — typically
 * "entry still exists in this session" or "session id is still in the index".
 * Returns the (possibly smaller) list for `sessionId` when provided, else all.
 */
export function pruneSaveStates(
  storage: SaveStateStorage | undefined,
  keep: (s: SaveState) => boolean,
  sessionId?: string,
): SaveState[] {
  const next = all(storage).filter(keep);
  write(storage, next);
  if (sessionId !== undefined) {
    return next
      .filter((s) => s.sessionId === sessionId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return next;
}
