/** Streamable HTTP on 127.0.0.1 only: Host + Origin checks, then a bearer token. Stateless. */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type Server } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Engine } from "../engine/api.ts";
import { createServer, type ServerOptions } from "./server.ts";

const digest = (s: string) => createHash("sha256").update(s).digest();

export function serveHttp(engine: Engine, o: ServerOptions & { port: number; token: string }): Promise<Server> {
  const expected = digest(`Bearer ${o.token}`);
  const http = createHttpServer(async (req, res) => {
    const reply = (status: number, headers: Record<string, string> = {}) => {
      res.writeHead(status, headers).end();
    };
    try {
      const { port } = http.address() as { port: number };
      const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      const { host, origin, authorization } = req.headers;
      if (!host || !hosts.includes(host)) return reply(403);
      if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) return reply(403);
      if (!timingSafeEqual(digest(authorization ?? ""), expected)) return reply(401, { "WWW-Authenticate": "Bearer" });
      if (req.url?.split("?")[0] !== "/mcp") return reply(404);
      if (req.method !== "POST") return reply(405, { Allow: "POST" });

      const server = createServer(engine, o);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => void server.close());
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      if (!res.headersSent) reply(500);
    }
  });
  return new Promise((ok, fail) => {
    http.once("error", fail);
    http.listen(o.port, "127.0.0.1", () => ok(http));
  });
}
