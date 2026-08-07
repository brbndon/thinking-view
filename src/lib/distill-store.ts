/**
 * Local distillation corpus — the ONLY write surface in the app, and it
 * never touches session files. Saved distillation reports (pasted from
 * third-party agent sessions) live as JSON files under DISTILLS_DIR
 * (default ~/.pi/thinking-view/distills), one file per report, so the
 * corpus accumulates across days and can be re-synthesized.
 *
 * Server-only (node:fs). File ids are validated against a strict pattern —
 * session ids and freeform text live inside the JSON, never in filenames.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";

export const DISTILLS_DIR = path.resolve(
  /* turbopackIgnore: true */
  process.env.DISTILLS_DIR ||
    path.join(os.homedir(), ".pi", "thinking-view", "distills"),
);

export interface StoredDistill {
  id: string;
  /** encoded route id of the source session */
  sessionId: string;
  /** session relPath snapshot (so the corpus survives session cleanup) */
  relPath: string;
  /** session title snapshot */
  title: string;
  /** session working directory snapshot */
  cwd: string;
  /** prompt variant label, or a freeform name for the report */
  variant: string;
  /** reviewer model, user-provided */
  model?: string;
  createdAt: string; // ISO
  text: string;
}

const ID_RE = /^[a-z0-9_-]{1,64}$/i;

export function isValidDistillId(id: string): boolean {
  return ID_RE.test(id);
}

function distillFilePath(id: string): string {
  return path.join(DISTILLS_DIR, `${id}.json`);
}

function parseFile(id: string): StoredDistill | null {
  if (!isValidDistillId(id)) return null;
  try {
    const d = JSON.parse(readFileSync(distillFilePath(id), "utf8")) as StoredDistill;
    if (typeof d.text === "string" && typeof d.sessionId === "string" && typeof d.id === "string") {
      return d;
    }
    return null;
  } catch {
    return null; // corrupt or unreadable — skip
  }
}

/** All stored distillations, newest first. Corrupt files are skipped. */
export function listDistills(): StoredDistill[] {
  let items: string[];
  try {
    items = readdirSync(DISTILLS_DIR);
  } catch {
    return [];
  }
  const out: StoredDistill[] = [];
  for (const f of items) {
    if (!f.endsWith(".json")) continue;
    const d = parseFile(f.slice(0, -5));
    if (d) out.push(d);
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getDistill(id: string): StoredDistill | null {
  return parseFile(id);
}

export function saveDistill(
  input: Omit<StoredDistill, "id" | "createdAt"> & { id?: string; createdAt?: string },
): StoredDistill {
  mkdirSync(DISTILLS_DIR, { recursive: true });
  const d: StoredDistill = {
    ...input,
    id:
      input.id && isValidDistillId(input.id)
        ? input.id
        : `d_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  writeFileSync(distillFilePath(d.id), JSON.stringify(d, null, 2), "utf8");
  return d;
}

export function deleteDistill(id: string): boolean {
  if (!isValidDistillId(id)) return false;
  try {
    rmSync(distillFilePath(id));
    return true;
  } catch {
    return false;
  }
}
