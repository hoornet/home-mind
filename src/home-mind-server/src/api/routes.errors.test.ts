import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import OpenAI from "openai";
import { createRouter } from "./routes.js";
import { captureConsole } from "../test-console.js";
import type { IChatEngine } from "../llm/interface.js";
import type { IMemoryStore } from "../memory/interface.js";

describe("a chat request the AI provider refuses", () => {
  const chat = vi.fn();
  let server: Server;
  let url: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api", createRouter({ chat } as unknown as IChatEngine, {} as IMemoryStore));
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));
  afterEach(() => vi.restoreAllMocks());

  const refuse = (status: number) =>
    chat.mockRejectedValue(
      OpenAI.APIError.generate(
        status,
        { error: { message: "Not allowed", code: "invalid_prompt", metadata: { flagged_input: "my dog Fido" } } },
        undefined,
        new Headers({ "set-cookie": "session=cookie" })
      )
    );
  const post = (path: string) =>
    fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "My dog is Fido" }),
    });

  it.each(["/chat", "/chat/stream"])("%s: the kind of error for the caller, the cause in the log", async (path) => {
    refuse(400);
    const logged = captureConsole();
    const answer = await (await post(path)).text();
    expect(answer).toContain("The AI provider returned an error (HTTP 400)");
    expect(logged()).toContain("HTTP 400 invalid_prompt: Not allowed");
    expect(answer + logged()).not.toMatch(/Fido|session=cookie/);
  });

  it.each(["/chat", "/chat/stream"])("%s: still says when the credit is used up", async (path) => {
    refuse(402);
    captureConsole();
    const response = await post(path);
    const answer = await response.text();
    if (path === "/chat") {
      expect(response.status).toBe(402);
      expect(JSON.parse(answer)).toEqual({ error: "usage_limit_reached" });
    } else {
      expect(answer).toBe('event: error\ndata: {"error":"usage_limit_reached"}\n\n');
    }
  });

  it("also when the provider says so in the middle of a stream", async () => {
    chat.mockRejectedValue(new OpenAI.APIError(undefined, { message: "no credit", code: 402 }, undefined, new Headers()));
    captureConsole();
    expect((await post("/chat")).status).toBe(402);
  });

  it("passes our own messages on", async () => {
    chat.mockRejectedValue(new Error("Shodh API error 503"));
    captureConsole();
    const response = await post("/chat");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Shodh API error 503" });
  });
});
