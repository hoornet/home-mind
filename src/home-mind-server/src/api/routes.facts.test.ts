import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { createRouter } from "./routes.js";
import type { IChatEngine } from "../llm/interface.js";
import type { IMemoryStore } from "../memory/interface.js";

describe("POST /api/memory/:userId/facts", () => {
  let server: Server | undefined;
  afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined))));

  it("stores a fact, but not a code or password", async () => {
    const addFactIfNew = vi.fn().mockResolvedValue("id-1");
    const app = express();
    app.use(express.json());
    app.use("/api", createRouter({} as IChatEngine, { addFactIfNew } as unknown as IMemoryStore));
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server!.once("listening", resolve));
    const add = (content: string) =>
      fetch(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/api/memory/home/facts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, category: "device" }),
      });

    const refused = await add("The front door code is 4711");
    expect(refused.status).toBe(422);
    expect(await refused.text()).not.toContain("4711");
    expect(addFactIfNew).not.toHaveBeenCalled();
    expect((await add("The front door is green")).status).toBe(201);
  });
});
