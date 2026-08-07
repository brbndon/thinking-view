/**
 * Same-origin guard for the app's write surface (POST/DELETE /api/distills).
 *
 * The server binds to 127.0.0.1 and pages use relative fetches, so browser
 * requests from the app itself always carry the server's own origin. A
 * cross-origin Origin header (or `null` — sandboxed iframes, file://) means
 * some other website is driving the request, which is the DNS-rebinding /
 * CSRF vector for localhost tools: reject it. Requests with no Origin
 * header (curl, local agents, tests) are allowed — they cannot be scripted
 * by a remote page.
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (origin === "null") return false;
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}
