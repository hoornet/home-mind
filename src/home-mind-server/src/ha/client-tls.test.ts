import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Config } from "../config.js";

// With certificate checks off, requests must go through the undici package's
// own fetch. Its Agent cannot be handed to Node's built-in fetch, which bundles
// another undici major and rejects it (UND_ERR_INVALID_ARG on Node 24).
const undiciFetch = vi.fn(
  async () =>
    new Response("[]", {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
);
const agentOptions: unknown[] = [];

vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>();
  class Agent {
    constructor(options: unknown) {
      agentOptions.push(options);
    }
  }
  return { ...actual, Agent, fetch: undiciFetch };
});

const { HomeAssistantClient } = await import("./client.js");

const config = (haUrl: string, haSkipTlsVerify: boolean): Config =>
  ({ haUrl, haToken: "test-token", haSkipTlsVerify }) as Config;

describe("HomeAssistantClient with certificate checks off", () => {
  let builtinFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    undiciFetch.mockClear();
    agentOptions.length = 0;
    builtinFetch = vi.fn(async () => new Response("[]", { status: 200 }));
    global.fetch = builtinFetch as unknown as typeof fetch;
  });

  it("sends HTTPS requests through undici's fetch with one reused Agent", async () => {
    const ha = new HomeAssistantClient(config("https://ha.local:8123", true));
    await ha.getEntities();
    ha["invalidateCache"]();
    await ha.getEntities();

    expect(builtinFetch).not.toHaveBeenCalled();
    expect(undiciFetch).toHaveBeenCalledTimes(2);
    const [url, init] = undiciFetch.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(url).toBe("https://ha.local:8123/api/states");
    expect(init.dispatcher).toBeDefined();
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
    expect(agentOptions).toEqual([{ connect: { rejectUnauthorized: false } }]);
  });

  it("sends template requests (text responses) the same way", async () => {
    const ha = new HomeAssistantClient(config("https://ha.local:8123", true));
    await ha.renderTemplate("{{ 1 }}");

    expect(builtinFetch).not.toHaveBeenCalled();
    expect(undiciFetch).toHaveBeenCalledTimes(1);
    const [url] = undiciFetch.mock.calls[0] as unknown as [string];
    expect(url).toBe("https://ha.local:8123/api/template");
  });

  it("keeps the built-in fetch for plain HTTP", async () => {
    const ha = new HomeAssistantClient(config("http://ha.local:8123", true));
    await ha.getEntities();

    expect(undiciFetch).not.toHaveBeenCalled();
    expect(builtinFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the built-in fetch when certificate checks are on", async () => {
    const ha = new HomeAssistantClient(config("https://ha.local:8123", false));
    await ha.getEntities();

    expect(undiciFetch).not.toHaveBeenCalled();
    expect(builtinFetch).toHaveBeenCalledTimes(1);
  });
});
