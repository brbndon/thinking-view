/**
 * Deterministic citation checks for distillation reports: which session
 * entry ids actually appear in a report, and which id-shaped tokens don't
 * exist in the session. Pure and client-safe — the same checker runs
 * server-side on saved distillations and client-side in the duel compare
 * view, so a claim's evidence can always be validated against the session.
 */
export interface CitationHit {
  id: string;
  count: number;
}

export interface CitationCheck {
  /** session entry ids that appear in the text, most-cited first */
  found: CitationHit[];
  /** total occurrences of known entry ids */
  foundCount: number;
  /** 8-hex id-shaped tokens in the text that are NOT ids of this session */
  unknown: CitationHit[];
  /** total occurrences of unknown id-shaped tokens */
  unknownCount: number;
}

/** pi entry ids are 8-char hex; the checker flags same-shaped tokens that
 *  aren't ids of the session under review (likely mis-cited or invented). */
const PI_ID_RE = /\b[a-f0-9]{8}\b/gi;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countOccurrences(text: string, id: string): number {
  const re = new RegExp(`\\b${escapeRegExp(id)}\\b`, "g");
  const ms = text.match(re);
  return ms ? ms.length : 0;
}

function sortedDesc(map: Map<string, number>): CitationHit[] {
  return [...map.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count);
}

export function verifyCitations(
  text: string,
  entryIds: Iterable<string>,
): CitationCheck {
  const ids = new Set(entryIds);
  const found = new Map<string, number>();
  for (const id of ids) {
    if (!id) continue;
    const n = countOccurrences(text, id);
    if (n > 0) found.set(id, n);
  }
  const unknown = new Map<string, number>();
  for (const m of text.matchAll(PI_ID_RE)) {
    const t = m[0].toLowerCase();
    if (!ids.has(t)) unknown.set(t, (unknown.get(t) ?? 0) + 1);
  }
  const f = sortedDesc(found);
  const u = sortedDesc(unknown);
  return {
    found: f,
    foundCount: f.reduce((a, h) => a + h.count, 0),
    unknown: u,
    unknownCount: u.reduce((a, h) => a + h.count, 0),
  };
}

export interface LinkSegment {
  text: string;
  /** set when this segment is a known entry id and should render as a link */
  entryId?: string;
}

/** Split text into segments where every known entry id becomes its own
 *  segment (for rendering as a deep link to the session entry). Safe for
 *  rendering: segments are plain strings, never markup. */
export function linkifySegments(
  text: string,
  entryIds: Iterable<string>,
): LinkSegment[] {
  const ids = [...new Set(entryIds)].filter(Boolean);
  if (!text || ids.length === 0) return [{ text }];
  const re = new RegExp(`\\b(?:${ids.map(escapeRegExp).join("|")})\\b`, "g");
  const out: LinkSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], entryId: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
