/** Client-safe session id helpers (no Node builtins). */

function b64encode(s: string): string {
  return btoa(unescape(encodeURIComponent(s)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64decode(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  return decodeURIComponent(escape(atob(b64 + pad)));
}

export function encodeSessionId(relPath: string): string {
  return b64encode(relPath);
}

export function decodeSessionId(id: string): string | null {
  try {
    return b64decode(id);
  } catch {
    return null;
  }
}
