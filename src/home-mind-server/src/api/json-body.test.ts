import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { JSON_BODY_OPTIONS, mountJsonBody } from "./json-body.js";

// The JSON parser runs before the token check, and the add-on publishes the
// port on the host, so whatever the parser does to a body, anyone on the
// network can make it do. At body-parser's defaults that included
// decompressing it, and CVE-2026-111497 (Node's Brotli decoder) was reachable
// that way with no token. These tests check that our options refuse a
// compressed body before any route, and that the defaults would have
// decompressed it, so the option is not mistaken for redundant once Node is
// patched.

const BODY = JSON.stringify({ message: "What is the temperature in the kitchen?" });

/** Post one body to a throwaway server parsing JSON with the given options. */
async function post(options: Parameters<typeof express.json>[0], body: string | Buffer, encoding?: string) {
  let reached = false;
  const app = express();
  app.post("/", express.json(options), (req: express.Request, res: express.Response) => {
    reached = true;
    res.json(req.body);
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const { port } = server.address() as AddressInfo;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (encoding) headers["content-encoding"] = encoding;
    const res = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", headers, body });
    return { status: res.status, reached, text: await res.text() };
  } finally {
    server.close();
  }
}

describe("JSON body parser options", () => {
  it("parses a plain JSON body", async () => {
    const res = await post(JSON_BODY_OPTIONS, BODY);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual(JSON.parse(BODY));
  });

  it.each([
    ["br", brotliCompressSync(BODY)],
    ["gzip", gzipSync(BODY)],
    ["deflate", deflateSync(BODY)],
  ])("refuses a %s body with 415 before any route", async (encoding, body) => {
    const res = await post(JSON_BODY_OPTIONS, body, encoding);
    expect(res.status).toBe(415);
    expect(res.reached).toBe(false);
  });

  it("proves body-parser's defaults would have decompressed it", async () => {
    const res = await post({}, brotliCompressSync(BODY), "br");
    expect(res.status).toBe(200);
    expect(res.reached).toBe(true);
  });
});

describe("mountJsonBody", () => {
  const SAID = "turn off the bedroom lamp";
  const MALFORMED = `{"message":"${SAID}",}`;

  /** Post to an app that mounts the body parser as index.ts does, and collect everything it logs. */
  async function postAndLog(body: string | Buffer, headers: Record<string, string> = {}, handled = true) {
    const logged: unknown[][] = [];
    for (const method of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
    }
    const app = express();
    // Express skips its own error log when NODE_ENV is "test".
    app.set("env", "production");
    if (handled) mountJsonBody(app);
    else app.use(express.json(JSON_BODY_OPTIONS));
    app.post("/", (_req, res) => void res.json({ ok: true }));
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body,
      });
      const text = await res.text();
      // Express logs from setImmediate, after the response can already be out.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { status: res.status, text, log: logged.map((args) => inspect(args)).join("\n") };
    } finally {
      server.close();
    }
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps what was said out of the log and the answer", async () => {
    const res = await postAndLog(MALFORMED);
    expect(res.status).toBe(400);
    expect(JSON.parse(res.text)).toEqual({ error: "The request body could not be read as JSON" });
    expect(res.log).toContain("Refused a request body: 400 entity.parse.failed");
    expect(res.log).not.toContain("bedroom");
    expect(res.text).not.toContain("bedroom");
  });

  it("keeps the parser's status for other refusals", async () => {
    const res = await postAndLog(gzipSync(BODY), { "content-encoding": "gzip" });
    expect(res.status).toBe(415);
    expect(res.log).toContain("415 encoding.unsupported");
  });

  it("lets a readable body through without logging", async () => {
    const res = await postAndLog(BODY);
    expect(res.status).toBe(200);
    expect(res.log).toBe("");
  });

  it("proves Express's default handler would have logged the body", async () => {
    const res = await postAndLog(MALFORMED, {}, false);
    expect(res.log).toContain(SAID);
  });
});
