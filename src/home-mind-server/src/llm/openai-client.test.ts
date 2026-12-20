import { captureConsole } from "../test-console.js";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Config } from "../config.js";
import type { IMemoryStore } from "../memory/interface.js";
import type { IConversationStore } from "../memory/types.js";
import type { IFactExtractor } from "./interface.js";
import type { HomeAssistantClient } from "../ha/client.js";
import { DeviceScanner } from "../ha/device-scanner.js";
import { TopologyScanner } from "../ha/topology-scanner.js";

// Async iterator helper for simulating OpenAI streams
function makeStream(chunks: object[]) {
  return {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next() {
          if (i < chunks.length)
            return { value: chunks[i++], done: false as const };
          return { value: undefined, done: true as const };
        },
      };
    },
  };
}

const mockCreate = vi.fn();

vi.mock("openai", () => {
  return {
    default: class MockOpenAI {
      chat = {
        completions: {
          create: mockCreate,
        },
      };
    },
  };
});

vi.mock("./tool-handler.js", () => ({
  handleToolCall: vi.fn().mockResolvedValue({ state: "on" }),
  extractAndStoreFacts: vi.fn().mockResolvedValue(1),
}));

import { OpenAIChatEngine } from "./openai-client.js";
import { resetTokenCapCache } from "./token-cap.js";
import { handleToolCall, extractAndStoreFacts } from "./tool-handler.js";
import { isConfirmed, recordPreview } from "./forget-confirmations.js";

describe("OpenAIChatEngine", () => {
  let engine: OpenAIChatEngine;
  let memory: IMemoryStore;
  let conversations: IConversationStore;
  let extractor: IFactExtractor;
  let ha: HomeAssistantClient;
  let config: Config;

  beforeEach(() => {
    resetTokenCapCache();
    mockCreate.mockReset();
    vi.mocked(handleToolCall).mockReset();
    vi.mocked(extractAndStoreFacts).mockReset();

    vi.mocked(handleToolCall).mockResolvedValue({ state: "on" });
    vi.mocked(extractAndStoreFacts).mockResolvedValue(1);

    memory = {
      getFactsWithinTokenLimit: vi.fn().mockResolvedValue([]),
    } as unknown as IMemoryStore;

    conversations = {
      getConversationHistory: vi.fn().mockReturnValue([]),
      storeMessage: vi.fn(),
      getKnownUsers: vi.fn().mockReturnValue([]),
      cleanupOldConversations: vi.fn().mockReturnValue(0),
      close: vi.fn(),
    } as unknown as IConversationStore;

    extractor = {} as IFactExtractor;

    ha = {} as HomeAssistantClient;

    config = {
      llmProvider: "openai",
      llmModel: "gpt-4o-mini",
      openaiApiKey: "test-key",
      memoryTokenLimit: 1500,
    } as Config;

    const mockScanner = {
      refreshIfStale: vi.fn().mockResolvedValue(undefined),
      hasProfiles: vi.fn().mockReturnValue(false),
      formatCheatSheet: vi.fn().mockReturnValue(""),
    } as unknown as DeviceScanner;
    const mockTopology = {
      refreshIfStale: vi.fn().mockResolvedValue(undefined),
      hasLayout: vi.fn().mockReturnValue(false),
      formatSection: vi.fn().mockReturnValue(""),
    } as unknown as TopologyScanner;
    engine = new OpenAIChatEngine(config, memory, conversations, extractor, ha, mockScanner, mockTopology);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("asks the memory for facts without handing it the message", async () => {
    mockCreate.mockResolvedValue(
      makeStream([{ choices: [{ delta: { content: "Hello" }, finish_reason: "stop" }] }])
    );
    await engine.chat({ message: "Hi", userId: "u" });
    expect(vi.mocked(memory.getFactsWithinTokenLimit).mock.calls).toEqual([["u", 1500]]);
  });

  it("accumulates text from stream deltas", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hello" }, finish_reason: null }] },
        { choices: [{ delta: { content: " world" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const result = await engine.chat({
      message: "Hi",
      userId: "user-1",
    });

    expect(result.response).toBe("Hello world");
  });

  it("fires onChunk callback for each text delta", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "A" }, finish_reason: null }] },
        { choices: [{ delta: { content: "B" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const chunks: string[] = [];
    await engine.chat({ message: "Hi", userId: "user-1" }, (chunk) =>
      chunks.push(chunk)
    );

    expect(chunks).toEqual(["A", "B"]);
  });

  it("accumulates tool call deltas across chunks", async () => {
    // First stream: tool call
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call-1",
                    function: { name: "get_state", arguments: '{"entity' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { arguments: '_id":"light.kitchen"}' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      ])
    );

    // Second stream: final response after tool result
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            { delta: { content: "The light is on" }, finish_reason: null },
          ],
        },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const result = await engine.chat({ message: "Is the light on?", userId: "user-1" });

    expect(handleToolCall).toHaveBeenCalledWith(
      ha,
      "get_state",
      { entity_id: "light.kitchen" },
      expect.objectContaining({ turnId: expect.any(String) })
    );
    expect(result.response).toBe("The light is on");
    expect(result.toolsUsed).toEqual(["get_state"]);
  });

  it("never logs a tool call's arguments itself, broken or at debug level", async () => {
    config.logLevel = "debug";
    const call = (args: string) =>
      makeStream([
        {
          choices: [
            {
              delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "call_service", arguments: args } }] },
              finish_reason: "tool_calls",
            },
          ],
        },
      ]);
    mockCreate
      .mockResolvedValueOnce(call('{"data":{"code":"4711"}}'))
      .mockResolvedValueOnce(call('{"data":{"code":"4711"'))
      .mockResolvedValueOnce(makeStream([{ choices: [{ delta: { content: "Done" }, finish_reason: "stop" }] }]));
    const logged = captureConsole();
    await engine.chat({ message: "Unlock the door", userId: "user-1" });
    expect(logged()).toContain("unparseable");
    expect(logged()).toContain("tool calls sent back: call_service");
    expect(logged()).not.toContain("4711");
  });

  it("sends a tool call's extra_content (Gemini thought signature) back", async () => {
    const extra = { google: { thought_signature: "sig-abc" } };
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call-1",
                    function: { name: "get_state", arguments: '{"entity_id":"light.a"}' },
                    extra_content: extra,
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      ])
    );
    mockCreate.mockResolvedValueOnce(
      makeStream([
        { choices: [{ delta: { content: "On" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({ message: "Light?", userId: "user-1" });

    const followUp = mockCreate.mock.calls[1][0].messages;
    const assistant = followUp.find((m: { role: string }) => m.role === "assistant");
    expect(assistant.tool_calls[0].extra_content).toEqual(extra);
  });

  it("runs tool calls even when finish_reason is stop (Gemini)", async () => {
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call-1", function: { name: "get_state", arguments: "{}" } },
                ],
              },
              finish_reason: "stop",
            },
          ],
        },
      ])
    );
    mockCreate.mockResolvedValueOnce(
      makeStream([{ choices: [{ delta: { content: "20 °C" }, finish_reason: "stop" }] }])
    );

    const result = await engine.chat({ message: "x", userId: "user-1" });

    expect(result.toolsUsed).toEqual(["get_state"]);
    expect(result.response).toBe("20 °C");
  });

  it("keeps Gemini's parallel calls apart when they arrive without an index", async () => {
    const sig = { google: { thought_signature: "sig" } };
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: { name: "get_state", arguments: '{"entity_id":"climate.obyvacka"}' },
                    extra_content: sig,
                  },
                ],
              },
              index: 0,
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    id: "call_2",
                    type: "function",
                    function: { name: "search_entities", arguments: '{"query":"obyvacka"}' },
                  },
                ],
              },
              index: 0,
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );
    mockCreate.mockResolvedValueOnce(
      makeStream([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }])
    );

    await engine.chat({ message: "x", userId: "user-1" });

    const assistant = mockCreate.mock.calls[1][0].messages.find(
      (m: { role: string }) => m.role === "assistant"
    );
    expect(assistant.tool_calls.map((c: { id: string }) => c.id)).toEqual(["call_1", "call_2"]);
    expect(assistant.tool_calls[1].function.arguments).toBe('{"query":"obyvacka"}');
    expect(assistant.tool_calls[0].extra_content).toEqual(sig);
    expect(assistant.tool_calls[1]).not.toHaveProperty("extra_content");
    expect(handleToolCall).toHaveBeenCalledTimes(2);
  });

  it("replies with actionDoneReply when a tool turn ends in silence", async () => {
    config.actionDoneReply = "Hotovo.";
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call-1", function: { name: "call_service", arguments: "{}" } },
                ],
              },
              finish_reason: "stop",
            },
          ],
        },
      ])
    );
    mockCreate.mockResolvedValueOnce(makeStream([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));

    const chunks: string[] = [];
    const result = await engine.chat({ message: "zapni svetlo", userId: "user-1" }, (c) =>
      chunks.push(c)
    );

    expect(result.response).toBe("Hotovo.");
    expect(result.error).toBeUndefined();
    expect(chunks).toEqual(["Hotovo."]);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it("does not say done when the tool failed", async () => {
    vi.mocked(handleToolCall).mockResolvedValueOnce({ error: "light.x is not available to you" });
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call-1", function: { name: "call_service", arguments: "{}" } },
                ],
              },
              finish_reason: "stop",
            },
          ],
        },
      ])
    );
    mockCreate.mockResolvedValueOnce(makeStream([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));

    const result = await engine.chat({ message: "zapni svetlo", userId: "user-1" });

    expect(result.response).toBe("");
    expect(result.error?.code).toBe("EMPTY_CONTENT");
  });

  it("does not say done over a content filter", async () => {
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call-1", function: { name: "call_service", arguments: "{}" } },
                ],
              },
              finish_reason: "stop",
            },
          ],
        },
      ])
    );
    mockCreate.mockResolvedValueOnce(
      makeStream([{ choices: [{ delta: {}, finish_reason: "content_filter" }] }])
    );

    const result = await engine.chat({ message: "x", userId: "user-1" });

    expect(result.response).toBe("");
    expect(result.error?.code).toBe("CONTENT_FILTERED");
  });

  it("keeps the truncation error when the cap ran out after a tool call", async () => {
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call-1", function: { name: "get_state", arguments: "{}" } },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        },
      ])
    );
    mockCreate.mockResolvedValueOnce(makeStream([{ choices: [{ delta: {}, finish_reason: "length" }] }]));

    const result = await engine.chat({ message: "x", userId: "user-1" });

    expect(result.response).toBe("");
    expect(result.error?.code).toBe("MAX_TOKENS_TRUNCATED");
  });

  it("keeps the empty-response error when no tool ran", async () => {
    mockCreate.mockResolvedValueOnce(makeStream([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));

    const result = await engine.chat({ message: "x", userId: "user-1" });

    expect(result.response).toBe("");
    expect(result.error?.code).toBe("EMPTY_CONTENT");
  });

  it("omits extra_content when the provider sends none", async () => {
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call-1", function: { name: "get_state", arguments: "{}" } },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        },
      ])
    );
    mockCreate.mockResolvedValueOnce(
      makeStream([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }])
    );

    await engine.chat({ message: "x", userId: "user-1" });

    const assistant = mockCreate.mock.calls[1][0].messages.find(
      (m: { role: string }) => m.role === "assistant"
    );
    expect(assistant.tool_calls[0]).not.toHaveProperty("extra_content");
  });

  it("passes reasoning_effort only when configured", async () => {
    mockCreate.mockResolvedValue(
      makeStream([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }])
    );
    await engine.chat({ message: "x", userId: "user-1" });
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty("reasoning_effort");

    config.reasoningEffort = "low";
    mockCreate.mockResolvedValue(
      makeStream([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }])
    );
    await engine.chat({ message: "x", userId: "user-1" });
    expect(mockCreate.mock.calls[1][0].reasoning_effort).toBe("low");
  });

  it("handles multiple tool calls in one response", async () => {
    // First stream: two tool calls
    mockCreate.mockResolvedValueOnce(
      makeStream([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call-1",
                    function: {
                      name: "get_state",
                      arguments: '{"entity_id":"sensor.temp"}',
                    },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 1,
                    id: "call-2",
                    function: {
                      name: "get_state",
                      arguments: '{"entity_id":"sensor.humidity"}',
                    },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      ])
    );

    // Second stream: final response
    mockCreate.mockResolvedValueOnce(
      makeStream([
        { choices: [{ delta: { content: "22°C, 45%" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const result = await engine.chat({ message: "temp and humidity?", userId: "user-1" });

    expect(handleToolCall).toHaveBeenCalledTimes(2);
    expect(result.toolsUsed).toEqual(["get_state", "get_state"]);
  });

  it("loads conversation history when conversationId provided", async () => {
    (conversations.getConversationHistory as ReturnType<typeof vi.fn>).mockReturnValue([
      { role: "user", content: "previous question" },
      { role: "assistant", content: "previous answer" },
    ]);

    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Response" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({
      message: "follow up",
      userId: "user-1",
      conversationId: "conv-1",
    });

    expect(conversations.getConversationHistory).toHaveBeenCalledWith("conv-1", 10);

    // Check messages passed to OpenAI include history
    const createCall = mockCreate.mock.calls[0][0];
    expect(createCall.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "user", content: "previous question" }),
        expect.objectContaining({
          role: "assistant",
          content: "previous answer",
        }),
      ])
    );
  });

  it("stores user and assistant messages when conversationId present", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hi!" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({
      message: "Hello",
      userId: "user-1",
      conversationId: "conv-1",
    });

    expect(conversations.storeMessage).toHaveBeenCalledWith(
      "conv-1",
      "user-1",
      "user",
      "Hello"
    );
    expect(conversations.storeMessage).toHaveBeenCalledWith(
      "conv-1",
      "user-1",
      "assistant",
      "Hi!"
    );
  });

  it("does not store messages when conversationId absent", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hi!" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({ message: "Hello", userId: "user-1" });

    expect(conversations.storeMessage).not.toHaveBeenCalled();
  });

  it("gives a spoken answer the same room as a written one", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Short" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({
      message: "Hi",
      userId: "user-1",
      isVoice: true,
    });

    const createCall = mockCreate.mock.calls[0][0];
    expect(createCall.max_tokens).toBe(8192);
  });

  it("uses max_tokens 8192 for non-voice mode", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Long" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({ message: "Hi", userId: "user-1" });

    const createCall = mockCreate.mock.calls[0][0];
    expect(createCall.max_tokens).toBe(8192);
  });

  it("retries with max_completion_tokens when the model rejects max_tokens", async () => {
    const rejection = Object.assign(
      new Error(
        "400 Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead."
      ),
      { status: 400, param: "max_tokens", code: "unsupported_parameter" }
    );
    mockCreate.mockRejectedValueOnce(rejection).mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hello" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const result = await engine.chat({ message: "Hi", userId: "user-1" });

    expect(result.response).toBe("Hello");
    expect(mockCreate.mock.calls[0][0].max_tokens).toBe(8192);
    expect(mockCreate.mock.calls[0][0].max_completion_tokens).toBeUndefined();
    expect(mockCreate.mock.calls[1][0].max_completion_tokens).toBe(8192);
    expect(mockCreate.mock.calls[1][0].max_tokens).toBeUndefined();
  });

  it("fires extractAndStoreFacts after response", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Response" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({ message: "Remember I like 22°C", userId: "user-1" });

    expect(extractAndStoreFacts).toHaveBeenCalledWith(
      memory,
      extractor,
      "user-1",
      "Remember I like 22°C",
      "Response",
      undefined // no forget_memory in this turn → nothing to filter out
    );
  });

  it("catches extraction errors without failing the response", async () => {
    vi.mocked(extractAndStoreFacts).mockRejectedValue(
      new Error("extraction failed")
    );

    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "OK" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    // Should not throw
    const result = await engine.chat({ message: "Hi", userId: "user-1" });
    expect(result.response).toBe("OK");

    // Wait for the fire-and-forget to settle
    await new Promise((r) => setTimeout(r, 10));
  });

  it("skips empty choices in stream", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [] },
        { choices: [{ delta: { content: "data" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const result = await engine.chat({ message: "Hi", userId: "user-1" });

    expect(result.response).toBe("data");
  });

  it("includes customPrompt in system message when provided", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hey!" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({
      message: "Hi",
      userId: "user-1",
      customPrompt: "You are Ava, a sarcastic AI.",
    });

    const createCall = mockCreate.mock.calls[0][0];
    const systemMsg = createCall.messages[0];
    expect(systemMsg.role).toBe("system");
    expect(systemMsg.content).toMatch(/^You are Ava, a sarcastic AI\./);
    expect(systemMsg.content).not.toContain("You are a helpful smart home assistant");
  });

  it("uses default identity when customPrompt absent", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hi" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    await engine.chat({ message: "Hi", userId: "user-1" });

    const createCall = mockCreate.mock.calls[0][0];
    const systemMsg = createCall.messages[0];
    expect(systemMsg.content).toContain("You are a helpful smart home assistant");
  });

  it("returns factsLearned as 0", async () => {
    mockCreate.mockResolvedValue(
      makeStream([
        { choices: [{ delta: { content: "Hi" }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ])
    );

    const result = await engine.chat({ message: "Hi", userId: "user-1" });

    expect(result.factsLearned).toBe(0);
  });

  describe("empty-response diagnostics", () => {
    it("attaches EMPTY_CONTENT error when finish_reason=stop with no text and no tool calls", async () => {
      mockCreate.mockResolvedValue(
        makeStream([{ choices: [{ delta: {}, finish_reason: "stop" }] }])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.response).toBe("");
      expect(result.error).toBeDefined();
      expect(result.error?.code).toBe("EMPTY_CONTENT");
      expect(result.error?.hint).toMatch(/OpenAI-compatible|tool calls/);
    });

    it("attaches MAX_TOKENS_TRUNCATED error when finish_reason=length with empty text", async () => {
      mockCreate.mockResolvedValue(
        makeStream([{ choices: [{ delta: {}, finish_reason: "length" }] }])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.error?.code).toBe("MAX_TOKENS_TRUNCATED");
      expect(result.error?.hint).toMatch(/ran out of room/);
    });

    it("blames reasoning only when the provider reports reasoning tokens", async () => {
      mockCreate.mockResolvedValue(
        makeStream([
          { choices: [{ delta: {}, finish_reason: "length" }] },
          {
            choices: [],
            usage: {
              prompt_tokens: 45231,
              completion_tokens: 4096,
              completion_tokens_details: { reasoning_tokens: 3612 },
            },
          },
        ])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.error?.code).toBe("MAX_TOKENS_TRUNCATED");
      expect(result.error?.hint).toMatch(/working the problem out/);
    });

    it("does not blame reasoning when the count is absent", async () => {
      // An endpoint that reports no reasoning tokens is not telling us there
      // were none, so the answer must not claim the model was thinking.
      mockCreate.mockResolvedValue(
        makeStream([
          { choices: [{ delta: {}, finish_reason: "length" }] },
          { choices: [], usage: { prompt_tokens: 900, completion_tokens: 4096 } },
        ])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.error?.hint).not.toMatch(/working the problem out/);
      expect(result.error?.hint).toMatch(/ran out of room/);
    });

    it("says so when a written answer was cut off part way", async () => {
      // The integration returns the text whenever there is any, so `error` never
      // reaches the reader. Without this the sentence simply stops.
      mockCreate.mockResolvedValue(
        makeStream([
          { choices: [{ delta: { content: "The kitchen sensor reads" }, finish_reason: "length" }] },
        ])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.response).toContain("The kitchen sensor reads");
      expect(result.response).toContain("ran out of room");
      expect(result.error).toBeUndefined();
    });

    it("keeps the spoken version of that notice short", async () => {
      mockCreate.mockResolvedValue(
        makeStream([
          { choices: [{ delta: { content: "It is 21 degrees" }, finish_reason: "length" }] },
        ])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1", isVoice: true });

      expect(result.response).toContain("It is 21 degrees");
      expect(result.response).toContain("ran out of room");
      expect(result.response).not.toContain("Home Mind settings");
    });

    it("leaves a complete answer untouched", async () => {
      mockCreate.mockResolvedValue(
        makeStream([
          { choices: [{ delta: { content: "It is 21 degrees." }, finish_reason: "stop" }] },
        ])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.response).toBe("It is 21 degrees.");
    });

    it("asks the endpoint for a usage breakdown on every streamed call", async () => {
      mockCreate.mockResolvedValue(
        makeStream([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }])
      );

      await engine.chat({ message: "Hi", userId: "user-1" });

      expect(mockCreate.mock.calls[0][0].stream_options).toEqual({
        include_usage: true,
      });
    });

    it("attaches CONTENT_FILTERED error when finish_reason=content_filter with empty text", async () => {
      mockCreate.mockResolvedValue(
        makeStream([{ choices: [{ delta: {}, finish_reason: "content_filter" }] }])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.error?.code).toBe("CONTENT_FILTERED");
    });

    it("does NOT attach error when the model returns text", async () => {
      mockCreate.mockResolvedValue(
        makeStream([
          { choices: [{ delta: { content: "Done" }, finish_reason: "stop" }] },
        ])
      );

      const result = await engine.chat({ message: "Hi", userId: "user-1" });

      expect(result.response).toBe("Done");
      expect(result.error).toBeUndefined();
    });
  });
});

describe("a tool that leaves the user something to answer", () => {
  const call = { index: 0, id: "c1", function: { name: "forget_memory", arguments: "{}" } };
  const SILENT = { choices: [{ delta: {}, finish_reason: "stop" }] };
  // The question counts although the turn after it was left unanswered.
  const HISTORY = [
    { role: "assistant", content: "Shall I? Reply yes." },
    { role: "user", content: "yes" },
  ];
  let history: typeof HISTORY;
  beforeEach(() => void (history = HISTORY));
  const CALL = { choices: [{ delta: { tool_calls: [call] }, finish_reason: "stop" }] };
  /** The answers of the model after its first tool call; a function first is that tool's result instead of a preview. */
  const asked = async (...given: (object | (() => object))[]) => {
    const own = typeof given[0] === "function" ? (given[0] as () => object) : undefined;
    const answers = own ? given.slice(1) : given;
    mockCreate.mockReset();
    mockCreate.mockResolvedValueOnce(makeStream([CALL]));
    for (const answer of answers) mockCreate.mockResolvedValueOnce(makeStream([answer]));
    vi.mocked(handleToolCall).mockImplementationOnce(async (_ha, _tool, _input, ctx) => {
      if (own) return own();
      recordPreview("conv-q", "user-1", "fact", { turnId: ctx?.turnId ?? "" });
      return { confirmation_required: true };
    });
    const engine = new OpenAIChatEngine(
      { llmModel: "m", openaiApiKey: "k", memoryTokenLimit: 1500, actionDoneReply: "Done." } as unknown as Config,
      { getFactsWithinTokenLimit: vi.fn().mockResolvedValue([]), mark: () => 0 } as unknown as IMemoryStore,
      { getConversationHistory: () => history, storeMessage: vi.fn() } as unknown as IConversationStore,
      {} as IFactExtractor,
      {} as HomeAssistantClient,
      new DeviceScanner({} as HomeAssistantClient),
      new TopologyScanner({} as HomeAssistantClient)
    );
    const result = await engine.chat({ message: "do it", userId: "user-1", conversationId: "conv-q" });
    expect(vi.mocked(handleToolCall).mock.lastCall?.[3]).toMatchObject({ message: "do it", arrived: expect.any(Number) });
    return { result, confirmed: isConfirmed("conv-q", "user-1", "fact", { turnId: "next" }) };
  };
  const QUESTION = { choices: [{ delta: { content: "Really?" }, finish_reason: "stop" }] };

  it("asks a silent model once more, without tools", async () => {
    const { result, confirmed } = await asked(SILENT, QUESTION);
    expect(result.response).toBe("Really?");
    expect(mockCreate.mock.calls[2][0].tool_choice).toBe("none");
    expect(confirmed).toBe(true);
  });

  it("knows the opening message from one after a turn the model left unanswered", async () => {
    for (const [before, previous] of [[HISTORY, "question"], [HISTORY.slice(1), "statement"], [[], undefined]] as const) {
      history = [...before];
      await asked(QUESTION);
      expect(vi.mocked(handleToolCall).mock.lastCall?.[3]?.previous).toBe(previous);
    }
  });

  it("also when the silent end has no finish reason", async () => {
    const { result } = await asked({ choices: [{ delta: {} }] }, QUESTION);
    expect(result.response).toBe("Really?");
  });

  it("takes spaces next to a dropped tool call for silence", async () => {
    const spaces = { choices: [{ delta: { content: "    ", tool_calls: [call] }, finish_reason: "stop" }] };
    const { confirmed } = await asked(SILENT, spaces);
    expect(confirmed).toBe(false);
  });

  it("also when another tool ran after it", async () => {
    const { result } = await asked(CALL, SILENT, QUESTION);
    expect(result.response).toBe("Really?");
  });

  it.each([
    ["only spaces", { choices: [{ delta: { content: "  " }, finish_reason: "stop" }] }],
    ["another tool call", CALL],
    ["no finish reason", { choices: [{ delta: {} }] }],
  ])("says that there was no answer: %s", async (_what, answer) => {
    const { result, confirmed } = await asked(answer === CALL ? SILENT : answer, answer);
    expect(result.response).toBe("");
    expect(result.error?.code).toBe("EMPTY_CONTENT");
    expect(result.error?.hint).not.toMatch(/limit/);
    expect(confirmed).toBe(false);
  });

  it("keeps the reason when the answer was filtered", async () => {
    const { result } = await asked({ choices: [{ delta: {}, finish_reason: "content_filter" }] });
    expect(result.error?.code).toBe("CONTENT_FILTERED");
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it.each(["needs_disambiguation", "no_match"])("asks a silent model once more after %s too", async (flag) => {
    const { result } = await asked(() => ({ [flag]: true }), SILENT, QUESTION);
    expect(result.response).toBe("Really?");
  });

  it("also when an unrelated tool ran after an open lookup", async () => {
    const OTHER = { choices: [{ delta: { tool_calls: [{ ...call, function: { name: "get_state", arguments: "{}" } }] }, finish_reason: "stop" }] };
    const { result } = await asked(() => ({ needs_disambiguation: true }), OTHER, SILENT, QUESTION);
    expect(result.response).toBe("Really?");
  });

  it("not when the lookup succeeded at the second try", async () => {
    const { result } = await asked(() => ({ no_match: true }), CALL, SILENT);
    expect(mockCreate).toHaveBeenCalledTimes(3);
    expect(result.response).toBe("Done.");
  });

  it("never reports it as done, and takes no later message for a yes", async () => {
    const { result, confirmed } = await asked(SILENT, SILENT);
    expect(result.response).toBe("");
    expect(result.error?.code).toBe("EMPTY_CONTENT");
    expect(mockCreate).toHaveBeenCalledTimes(3);
    expect(confirmed).toBe(false);
  });
});
