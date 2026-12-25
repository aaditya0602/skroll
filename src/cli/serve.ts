/** Tiny static server for one build folder. */
import { createReadStream, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** null = ignore the header, "bad" = 416, else inclusive byte bounds. */
export function parseRange(header: string | undefined, size: number): [number, number] | "bad" | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? "bad" : [start, end];
}

export interface ServeOptions {
  root: string;
  host?: string;
  port?: number;
  /** When set, every URL must start with /<token>/. Otherwise only localhost Host headers are served. */
  token?: string;
}

export function serve({ root, host = "127.0.0.1", port = 0, token }: ServeOptions): Promise<Server> {
  const server = createServer((req, res) => {
    const reply = (status: number, headers: Record<string, string> = {}) => {
      res.writeHead(status, headers).end();
    };
    if (req.method !== "GET" && req.method !== "HEAD") return reply(405, { Allow: "GET, HEAD" });
    // DNS rebinding: a web page must not be able to read the course through its own hostname.
    if (!token && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) return reply(403);

    let path: string;
    try {
      path = decodeURIComponent((req.url ?? "/").split("?")[0]!);
    } catch {
      return reply(400);
    }
    if (token) {
      if (path === `/${token}`) return reply(301, { Location: `/${token}/` });
      if (!path.startsWith(`/${token}/`)) return reply(404);
      path = path.slice(token.length + 1);
    }
    if (path.endsWith("/")) path += "index.html";

    const file = resolve(root, `.${path}`);
    const rel = relative(resolve(root), file);
    if (/[\\\0:]/.test(path) || isAbsolute(rel) || rel.split(sep).some((p) => p.startsWith("."))) return reply(404);
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) return reply(404);

    const headers: Record<string, string> = {
      "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    };
    const range = parseRange(req.headers.range, stat.size);
    if (range === "bad") return reply(416, { "Content-Range": `bytes */${stat.size}` });
    const [start, end] = range ?? [0, stat.size - 1];
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    headers["Content-Length"] = String(end - start + 1);
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === "HEAD" || stat.size === 0) return res.end();
    createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => ok(server));
  });
}
