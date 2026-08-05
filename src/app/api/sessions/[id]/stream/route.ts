import { decodeSessionId } from "@/lib/ids";
import { createSessionWatcher, resolveSessionFile } from "@/lib/sessions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function encodeEvent(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Server-Sent Events stream for a session file. Sends a full "snapshot"
 *  on connect (or on file replacement), then "delta" batches as entries are
 *  appended, plus periodic "ping" heartbeats carrying mtime so the client
 *  can tell live vs. idle. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const rel = decodeSessionId(id);
  if (!rel) {
    return new Response("Invalid session id", { status: 400 });
  }
  if (!resolveSessionFile(rel)) {
    return new Response("Session not found", { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastMtime = 0;
      let stop: () => void = () => {};
      let ping: ReturnType<typeof setInterval> | undefined = undefined;
      const send = (name: string, data: unknown) => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(encodeEvent(name, data)));
          } catch {
            close();
          }
        }
      };

      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
        stop();
        if (ping) clearInterval(ping);
      };

      stop = createSessionWatcher(
        rel,
        (ev) => {
          lastMtime = ev.mtimeMs;
          if (ev.reset) {
            send("snapshot", { entries: ev.entries, mtimeMs: ev.mtimeMs });
          } else if (ev.entries.length) {
            send("delta", { entries: ev.entries, mtimeMs: ev.mtimeMs });
          }
        },
        () => close(),
      );

      ping = setInterval(() => {
        if (!closed) send("ping", { mtimeMs: lastMtime });
      }, 10_000);

      req.signal.addEventListener("abort", close);
    },
    cancel() {
      /* closed */
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
