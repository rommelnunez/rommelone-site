import fs from "fs";
import path from "path";

/**
 * Dev only: streams a message whenever a content file changes, so open pages
 * can refresh. Next reloads on code changes but not on the markdown/YAML that
 * the site reads from disk (_data/, projects/). See components/ContentReloader.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const WATCHED_DIRS = ["_data", "projects"];

export function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return new Response("Not found", { status: 404 });
  }

  const encoder = new TextEncoder();
  const watchers: fs.FSWatcher[] = [];
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // Stream already closed.
        }
      };

      for (const dir of WATCHED_DIRS) {
        const full = path.join(process.cwd(), dir);
        if (!fs.existsSync(full)) continue;
        watchers.push(
          fs.watch(full, { recursive: true }, () => {
            // Editors often write a file in several steps; send one event.
            if (debounce) clearTimeout(debounce);
            debounce = setTimeout(() => send("data: change\n\n"), 150);
          })
        );
      }

      send(": connected\n\n");
      heartbeat = setInterval(() => send(": ping\n\n"), 25_000);
    },
    cancel() {
      cleanup();
    },
  });

  const cleanup = () => {
    watchers.forEach((watcher) => watcher.close());
    if (debounce) clearTimeout(debounce);
    if (heartbeat) clearInterval(heartbeat);
  };
  request.signal.addEventListener("abort", cleanup);

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
