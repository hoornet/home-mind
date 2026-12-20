import { APIError } from "@anthropic-ai/sdk/error";
import { captureConsole } from "../test-console.js";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockCreate = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: mockCreate };
  },
}));

import { FactExtractor } from "./extractor.js";

const factsJson = JSON.stringify([
  { content: "User prefers 22°C", category: "preference", replaces: [] },
]);

describe("FactExtractor", () => {
  let extractor: FactExtractor;

  beforeEach(() => {
    extractor = new FactExtractor("test-key", "claude-haiku-5-5");
    mockCreate.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses a reply that is a single text block", async () => {
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: factsJson }] });

    const facts = await extractor.extract("I like 22°C", "Noted.");

    expect(facts).toHaveLength(1);
    expect(facts[0].content).toBe("User prefers 22°C");
  });

  it("never logs a broken answer, which holds what the user said", async () => {
    const logged = captureConsole();
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: "Fido is the dog" }] });
    expect(await extractor.extract("My dog is Fido", "Noted.")).toEqual([]);
    expect(logged()).toContain("characters");
    expect(logged()).not.toContain("Fido");
  });

  it("logs why the provider refused, without what it sent back", async () => {
    const logged = captureConsole();
    mockCreate.mockRejectedValue(
      APIError.generate(400, { error: { message: "Not allowed" }, input: "Fido" }, undefined, new Headers({ "set-cookie": "cookie" }))
    );
    expect(await extractor.extract("My dog is Fido", "Noted.")).toEqual([]);
    expect(logged()).toContain("HTTP 400");
    expect(logged()).toContain("Not allowed");
    expect(logged()).not.toMatch(/Fido|cookie/);
  });

  it("reads past a leading thinking block", async () => {
    mockCreate.mockResolvedValue({
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: factsJson },
      ],
    });

    const facts = await extractor.extract("I like 22°C", "Noted.");

    expect(facts).toHaveLength(1);
    expect(facts[0].category).toBe("preference");
  });

  it("joins JSON split across text blocks", async () => {
    const middle = Math.floor(factsJson.length / 2);
    mockCreate.mockResolvedValue({
      content: [
        { type: "text", text: factsJson.slice(0, middle) },
        { type: "text", text: factsJson.slice(middle) },
      ],
    });

    const facts = await extractor.extract("I like 22°C", "Noted.");

    expect(facts).toHaveLength(1);
  });

  it("leaves room for thinking and says so when it ran out anyway", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue({
      content: [{ type: "text", text: '[{"content": "User' }],
      stop_reason: "max_tokens",
    });

    expect(await extractor.extract("I like 22°C", "Noted.")).toEqual([]);
    expect(mockCreate.mock.calls.at(-1)![0].max_tokens).toBe(4096);
    expect(String(warned.mock.calls)).toContain("ran out of room");
    warned.mockRestore();
    logged.mockRestore();
  });

  it("returns no facts when the reply holds no text", async () => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockCreate.mockResolvedValue({
      content: [{ type: "thinking", thinking: "", signature: "sig" }],
    });

    const facts = await extractor.extract("I like 22°C", "Noted.");

    expect(facts).toEqual([]);
    expect(logged).toHaveBeenCalled();
  });
});
