import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseRange, serve } from "../../src/cli/serve.ts";

const tmp = mkdtempSync(join(tmpdir(), "skroll-serve-"));
const root = join(tmp, "build");
let plain: Server;
let lan: Server;

beforeAll(async () => {
  mkdirSync(join(root, "audio"), { recursive: true });
  writeFileSync(join(root, "index.html"), "<p>hi</p>");
  writeFileSync(join(root, "audio", "r1.mp3"), "0123456789");
  writeFileSync(join(tmp, "secret.txt"), "secret");
  plain = await serve({ root });
  lan = await serve({ root, token: "tok" });
});
afterAll(() => {
  plain.close();
  lan.close();
  rmSync(tmp, { recursive: true, force: true });
});

/** node:http keeps the path exactly as written, unlike fetch. */
function get(server: Server, path: string, headers: Record<string, string> = {}, method = "GET") {
  const { port } = server.address() as { port: number };
  return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((ok, fail) => {
    request({ host: "127.0.0.1", port, path, headers, method }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d)).on("end", () => ok({ status: res.statusCode!, headers: res.headers, body }));
    })
      .on("error", fail)
      .end();
  });
}

describe("static server", () => {
  it("serves files with MIME types", async () => {
    expect(await get(plain, "/")).toMatchObject({ status: 200, body: "<p>hi</p>", headers: { "content-type": "text/html; charset=utf-8" } });
    expect((await get(plain, "/audio/r1.mp3?x=1")).headers).toMatchObject({ "content-type": "audio/mpeg", "accept-ranges": "bytes" });
    expect(await get(plain, "/audio/r1.mp3", {}, "HEAD")).toMatchObject({ status: 200, body: "", headers: { "content-length": "10" } });
    expect((await get(plain, "/", {}, "POST")).status).toBe(405);
  });

  it("honours Range requests", async () => {
    const part = (range: string) => get(plain, "/audio/r1.mp3", { range });
    expect(await part("bytes=0-1")).toMatchObject({ status: 206, body: "01", headers: { "content-range": "bytes 0-1/10", "content-length": "2" } });
    expect((await part("bytes=7-")).body).toBe("789");
    expect((await part("bytes=-2")).body).toBe("89");
    expect((await part("bytes=8-99")).body).toBe("89");
    expect(await part("bytes=10-")).toMatchObject({ status: 416, headers: { "content-range": "bytes */10" } });
    expect(parseRange("bytes=0-1,3-4", 10)).toBeNull();
  });

  it("blocks traversal and foreign Host headers", async () => {
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..%5csecret.txt", "/audio/../../secret.txt", "/C:/Windows/win.ini", "/%00", "/audio"]) {
      const r = await get(plain, path);
      expect(r.status, path).toBe(404);
      expect(r.body).not.toContain("secret");
    }
    expect((await get(plain, "/%zz")).status).toBe(400);
    expect((await get(plain, "/", { host: "evil.example" })).status).toBe(403);
  });

  it("requires the token when one is set", async () => {
    expect((await get(lan, "/")).status).toBe(404);
    expect((await get(lan, "/nope/index.html")).status).toBe(404);
    expect(await get(lan, "/tok")).toMatchObject({ status: 301, headers: { location: "/tok/" } });
    expect((await get(lan, "/tok/", { host: "192.168.1.2" })).body).toBe("<p>hi</p>");
    expect((await get(lan, "/tok/../secret.txt")).status).toBe(404);
  });
});
