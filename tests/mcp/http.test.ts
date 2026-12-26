import { request, type Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serveHttp } from "../../src/mcp/http.ts";
import { fakeEngine } from "../cli/fake.ts";

let server: Server;
let port: number;
beforeAll(async () => {
  server = await serveHttp(fakeEngine().engine, { port: 0, token: "s3cret" });
  port = (server.address() as { port: number }).port;
});
afterAll(() => void server.close());

const status = (headers: Record<string, string>, method = "POST", path = "/mcp") =>
  new Promise<number>((ok, fail) => {
    request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      res.resume();
      ok(res.statusCode!);
    })
      .on("error", fail)
      .end(method === "POST" ? "{}" : undefined);
  });
const auth = { authorization: "Bearer s3cret" };

describe("mcp over http", () => {
  it("binds to loopback", () => {
    expect((server.address() as { address: string }).address).toBe("127.0.0.1");
  });

  it("requires the bearer token and a local Host and Origin", async () => {
    expect(await status({})).toBe(401);
    expect(await status({ authorization: "Bearer wrong" })).toBe(401);
    expect(await status({ ...auth, origin: "https://evil.example" })).toBe(403);
    expect(await status({ ...auth, origin: "null" })).toBe(403);
    expect(await status({ ...auth, host: "evil.example" })).toBe(403);
    expect(await status(auth, "GET")).toBe(405);
    expect(await status(auth, "POST", "/other")).toBe(404);
  });

  it("works end to end with the SDK client", async () => {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: auth } }),
    );
    expect((await client.listTools()).tools).toHaveLength(12);
    const r = await client.callTool({ name: "skroll_get_course_status", arguments: { courseId: "demo" } });
    expect(r.isError).toBeFalsy();
    await client.close();
  });
});
