import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const PORT = Number(process.env.SOLPROBE_WEB_PORT ?? 4200);
const ROOT = process.cwd();
const WEB_ROOT = join(ROOT, "apps", "web");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function resolvePath(url: string): string {
  if (url === "/" || url === "") return join(WEB_ROOT, "index.html");
  return join(WEB_ROOT, url.replace(/^\/+/, ""));
}

createServer(async (request, response) => {
  const url = request.url ?? "/";
  const path = resolvePath(url);
  const ext = extname(path);
  const type = MIME[ext] ?? "text/plain; charset=utf-8";

  try {
    const file = await readFile(path);
    response.statusCode = 200;
    response.setHeader("Content-Type", type);
    response.end(file);
  } catch {
    response.statusCode = 404;
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    response.end("Not found");
  }
}).listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`[solprobe-web] listening on http://127.0.0.1:${PORT}\n`);
});
