import { captureConsole } from "../test-console.js";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { handleToolCall, extractAndStoreFacts, filterExtractedFacts, normalizeTimestamp, type ToolContext } from "./tool-handler.js";
import { clearConversation, markShown } from "./forget-confirmations.js";
import type { HomeAssistantClient } from "../ha/client.js";
import { notExposedMessage } from "../ha/exposure.js";
import type { IMemoryStore } from "../memory/interface.js";
import type { IFactExtractor } from "./interface.js";
import type { ExtractedFact } from "../memory/types.js";

/** A new turn: the user has seen the answer to the one before. */
let previousTurn = "";
function nextTurn(turnId: string): string {
  if (turnId !== previousTurn) markShown(previousTurn);
  previousTurn = turnId;
  return turnId;
}

describe("handleToolCall", () => {
  let ha: HomeAssistantClient;

  beforeEach(() => {
    ha = {
      getState: vi.fn().mockResolvedValue({ state: "on" }),
      getEntities: vi.fn().mockResolvedValue([{ entity_id: "light.kitchen" }]),
      searchEntities: vi.fn().mockResolvedValue([{ entity_id: "light.bed" }]),
      callService: vi.fn().mockResolvedValue({ success: true }),
      callServiceAsAssistant: vi.fn().mockResolvedValue({ success: true }),
      getHistory: vi.fn().mockResolvedValue([{ state: "22" }]),
    } as unknown as HomeAssistantClient;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("dispatches get_state to ha.getState", async () => {
    const result = await handleToolCall(ha, "get_state", {
      entity_id: "light.kitchen",
    });

    expect(ha.getState).toHaveBeenCalledWith("light.kitchen");
    expect(result).toEqual({ state: "on" });
  });

  it("hands the model no credentials or coordinates", async () => {
    vi.mocked(ha.getState).mockResolvedValueOnce({
      entity_id: "sensor.garden",
      state: "idle",
      attributes: { access_token: "abc", entity_picture: "/api/picture/garden?token=abc", friendly_name: "Garden" },
      last_changed: "",
      last_updated: "",
    });
    expect(await handleToolCall(ha, "get_state", { entity_id: "sensor.garden" })).toEqual({
      entity_id: "sensor.garden",
      state: "idle",
      attributes: { friendly_name: "Garden" },
      last_changed: "",
      last_updated: "",
    });
    const phone = { entity_id: "device_tracker.phone", state: "home", attributes: { latitude: 46, longitude: 14, friendly_name: "Phone" } };
    const shown = [{ entity_id: "device_tracker.phone", state: "home", attributes: { friendly_name: "Phone" } }];
    vi.mocked(ha.getEntities).mockResolvedValueOnce([phone] as never);
    expect(await handleToolCall(ha, "get_entities", {})).toEqual(shown);
    vi.mocked(ha.searchEntities).mockResolvedValueOnce([phone] as never);
    expect(await handleToolCall(ha, "search_entities", { query: "phone" })).toEqual(shown);
    vi.mocked(ha.callServiceAsAssistant).mockResolvedValueOnce({ changed_states: [phone], service_response: {} } as never);
    expect(await handleToolCall(ha, "call_service", { domain: "light", service: "turn_on", entity_id: "light.kitchen" })).toEqual({
      changed_states: shown,
      service_response: {},
    });
    vi.mocked(ha.getHistory).mockResolvedValueOnce([
      { entity_id: "sensor.van", state: "46.0512,14.5051", last_changed: "2026-01-01T08:00:00Z" },
      { entity_id: "sensor.van", state: "parked", last_changed: "2026-01-01T09:00:00Z" },
    ] as never);
    expect(await handleToolCall(ha, "get_history", { entity_id: "sensor.van" })).toEqual({
      entity_id: "sensor.van",
      kind: "raw",
      points: [{ last_changed: "2026-01-01T08:00:00Z" }, { state: "parked", last_changed: "2026-01-01T09:00:00Z" }],
    });
  });

  it("dispatches get_entities to ha.getEntities", async () => {
    const result = await handleToolCall(ha, "get_entities", {
      domain: "light",
    });

    expect(ha.getEntities).toHaveBeenCalledWith("light");
    expect(result).toEqual([{ entity_id: "light.kitchen" }]);
  });

  it("dispatches get_entities without domain", async () => {
    await handleToolCall(ha, "get_entities", {});

    expect(ha.getEntities).toHaveBeenCalledWith(undefined);
  });

  it("dispatches search_entities to ha.searchEntities", async () => {
    const result = await handleToolCall(ha, "search_entities", {
      query: "bedroom",
    });

    expect(ha.searchEntities).toHaveBeenCalledWith("bedroom");
    expect(result).toEqual([{ entity_id: "light.bed" }]);
  });

  it("dispatches call_service to ha.callServiceAsAssistant", async () => {
    const result = await handleToolCall(ha, "call_service", {
      domain: "light",
      service: "turn_on",
      entity_id: "light.kitchen",
      data: { brightness: 255 },
    });

    expect(ha.callServiceAsAssistant).toHaveBeenCalledWith("light", "turn_on", "light.kitchen", {
      brightness: 255,
    });
    expect(ha.callService).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("dispatches get_history to ha.getHistory", async () => {
    const result = await handleToolCall(ha, "get_history", {
      entity_id: "sensor.temp",
      start_time: "2026-01-01T00:00:00Z",
      end_time: "2026-01-02T00:00:00Z",
    });

    expect(ha.getHistory).toHaveBeenCalledWith(
      "sensor.temp",
      "2026-01-01T00:00:00Z",
      "2026-01-02T00:00:00Z"
    );
    // A short history is summarized as raw points, keyed by entity so the model
    // is not told the id on every row.
    expect(result).toEqual({
      entity_id: "sensor.temp",
      kind: "raw",
      points: [{ state: "22", last_changed: undefined }],
    });
  });

  it("returns error for unknown tool", async () => {
    const result = await handleToolCall(ha, "nonexistent_tool", {});

    expect(result).toEqual({ error: "Unknown tool: nonexistent_tool" });
  });

  it("wraps exceptions in error object", async () => {
    (ha.getState as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("Connection refused")
    );

    const result = await handleToolCall(ha, "get_state", {
      entity_id: "light.kitchen",
    });

    expect(result).toEqual({ error: "Connection refused" });
  });

  it("wraps non-Error exceptions in error object", async () => {
    (ha.getState as ReturnType<typeof vi.fn>).mockRejectedValue("string error");

    const result = await handleToolCall(ha, "get_state", {
      entity_id: "light.kitchen",
    });

    expect(result).toEqual({ error: "string error" });
  });

  it("hands the model the reason an unexposed entity was refused", async () => {
    // The client refuses before the request goes out; this is the contract that
    // the refusal reaches the model as words instead of failing the turn.
    (ha.getState as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error(notExposedMessage("light.kitchen_table_1"))
    );

    const result = await handleToolCall(ha, "get_state", {
      entity_id: "light.kitchen_table_1",
    });

    expect(result).toEqual({ error: expect.stringContaining("not available to you") });
    expect(result).toEqual({ error: expect.stringContaining("Do not retry") });
  });
});

describe("filterExtractedFacts", () => {
  it("keeps valid facts", () => {
    const facts: ExtractedFact[] = [
      { content: "User prefers 22°C for the bedroom", category: "preference", confidence: 0.9 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(1);
    expect(skipped).toHaveLength(0);
  });

  it("skips facts shorter than 10 characters", () => {
    const facts: ExtractedFact[] = [
      { content: "Too short", category: "preference", confidence: 0.9 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(0);
    expect(skipped).toHaveLength(1);
    expect(skipped[0].reason).toContain("too short");
  });

  it("skips facts with transient state patterns", () => {
    const transientFacts: ExtractedFact[] = [
      { content: "Kitchen light is currently displaying red color", category: "device" },
      { content: "Sensor is showing 22 degrees right now in the bedroom", category: "baseline" },
      { content: "The light was just turned on by the assistant", category: "device" },
      { content: "Temperature is now set to 25 degrees", category: "device" },
    ];
    const { kept, skipped } = filterExtractedFacts(transientFacts);
    expect(kept).toHaveLength(0);
    expect(skipped).toHaveLength(4);
    for (const s of skipped) {
      expect(s.reason).toContain("transient");
    }
  });

  it("skips facts with confidence below 0.5", () => {
    const facts: ExtractedFact[] = [
      { content: "User might prefer warm lighting", category: "preference", confidence: 0.3 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(0);
    expect(skipped[0].reason).toContain("low confidence");
  });

  it("keeps facts without confidence field (defaults to acceptable)", () => {
    const facts: ExtractedFact[] = [
      { content: "User prefers lights dim in the evening", category: "preference" },
    ];
    const { kept } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(1);
  });

  it("skips device spec/capability dump facts", () => {
    const facts: ExtractedFact[] = [
      { content: "light.led_strip_colors_kitchen supports RGBW and color_temp modes", category: "device", confidence: 0.9 },
      { content: "light.kitchen supports 170 effects including rainbow and fire", category: "device", confidence: 0.8 },
      { content: "The entity has supported_color modes of rgbw and xy", category: "device", confidence: 0.85 },
      { content: "Device supports brightness and on_off color modes", category: "device", confidence: 0.9 },
      { content: "The light has a firmware version 2.1.3 installed", category: "device", confidence: 0.7 },
      { content: "Light strip supports rgb color mode natively", category: "device", confidence: 0.8 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(0);
    expect(skipped).toHaveLength(6);
    for (const s of skipped) {
      expect(s.reason).toContain("device spec");
    }
  });

  it("skips command echo facts (restating what assistant did)", () => {
    const facts: ExtractedFact[] = [
      { content: "Kitchen light was set to red color by the assistant", category: "device", confidence: 0.8 },
      { content: "Bedroom brightness was changed to 50 percent", category: "device", confidence: 0.7 },
      { content: "Living room light was turned off at night", category: "device", confidence: 0.8 },
      { content: "Temperature has been set to 22 degrees in the bedroom", category: "baseline", confidence: 0.8 },
      { content: "The light color has been changed to blue", category: "device", confidence: 0.7 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(0);
    expect(skipped).toHaveLength(5);
    for (const s of skipped) {
      expect(s.reason).toContain("command echo");
    }
  });

  it("does not false-positive on legitimate facts containing similar words", () => {
    const facts: ExtractedFact[] = [
      { content: "User's name is Jure and he supports open source projects", category: "identity", confidence: 0.9 },
      { content: "User prefers warm white color temperature for evenings", category: "preference", confidence: 0.85 },
      { content: "User calls the kitchen LED strip Big Bertha", category: "device", confidence: 0.9 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(3);
    expect(skipped).toHaveLength(0);
  });

  it("applies all filters and returns mixed results", () => {
    const facts: ExtractedFact[] = [
      { content: "User's name is Jure", category: "identity", confidence: 1.0 },
      { content: "short", category: "preference", confidence: 0.9 },
      { content: "Light is currently red in the kitchen", category: "device", confidence: 0.8 },
      { content: "Maybe the user likes blue lights", category: "preference", confidence: 0.2 },
    ];
    const { kept, skipped } = filterExtractedFacts(facts);
    expect(kept).toHaveLength(1);
    expect(kept[0].content).toBe("User's name is Jure");
    expect(skipped).toHaveLength(3);
  });
});

describe("extractAndStoreFacts", () => {
  let memory: IMemoryStore;
  let extractor: IFactExtractor;

  beforeEach(() => {
    memory = {
      getFacts: vi.fn().mockResolvedValue([
        { id: "old-1", content: "old fact", category: "preference" },
      ]),
      addFact: vi.fn().mockResolvedValue("new-id"),
      addFacts: vi.fn().mockResolvedValue(["new-id"]),
      deleteFact: vi.fn().mockResolvedValue(true),
    } as unknown as IMemoryStore;

    extractor = {
      extract: vi.fn().mockResolvedValue([
        {
          content: "User prefers 22°C for bedroom",
          category: "preference",
          confidence: 0.9,
          replaces: ["old-1"],
        },
      ]),
    } as unknown as IFactExtractor;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("calls getFacts, extract, deleteFact for replaced, addFacts for new", async () => {
    const count = await extractAndStoreFacts(
      memory,
      extractor,
      "user-1",
      "I prefer 22",
      "Got it!"
    );

    expect(memory.getFacts).toHaveBeenCalledWith("user-1");
    expect(extractor.extract).toHaveBeenCalledWith("I prefer 22", "Got it!", [
      { id: "old-1", content: "old fact", category: "preference" },
    ]);
    expect(memory.deleteFact).toHaveBeenCalledWith("user-1", "old-1");
    expect(memory.addFacts).toHaveBeenCalledWith("user-1", [
      { content: "User prefers 22°C for bedroom", category: "preference", confidence: 0.9 },
    ]);
    expect(count).toBe(1);
  });

  it("stores multiple facts via batch and returns correct count", async () => {
    (extractor.extract as ReturnType<typeof vi.fn>).mockResolvedValue([
      { content: "Fact A is a long enough preference", category: "preference", confidence: 0.8, replaces: [] },
      { content: "Fact B is identity information", category: "identity", confidence: 0.9, replaces: [] },
      { content: "Fact C is baseline sensor data", category: "baseline", confidence: 0.7, replaces: [] },
    ]);
    (memory.addFacts as ReturnType<typeof vi.fn>).mockResolvedValue(["id-1", "id-2", "id-3"]);

    const count = await extractAndStoreFacts(
      memory,
      extractor,
      "user-1",
      "msg",
      "resp"
    );

    expect(count).toBe(3);
    expect(memory.addFacts).toHaveBeenCalledTimes(1);
  });

  it("returns 0 when extraction yields no facts", async () => {
    (extractor.extract as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const count = await extractAndStoreFacts(
      memory,
      extractor,
      "user-1",
      "msg",
      "resp"
    );

    expect(count).toBe(0);
    expect(memory.addFacts).not.toHaveBeenCalled();
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("does not call deleteFact when replaces is empty", async () => {
    (extractor.extract as ReturnType<typeof vi.fn>).mockResolvedValue([
      { content: "New fact about user preference", category: "preference", confidence: 0.8, replaces: [] },
    ]);

    await extractAndStoreFacts(memory, extractor, "user-1", "msg", "resp");

    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("does not call deleteFact when replaces is undefined", async () => {
    (extractor.extract as ReturnType<typeof vi.fn>).mockResolvedValue([
      { content: "New fact about user preference", category: "preference", confidence: 0.8 },
    ]);

    await extractAndStoreFacts(memory, extractor, "user-1", "msg", "resp");

    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("filters out garbage facts before storing", async () => {
    (extractor.extract as ReturnType<typeof vi.fn>).mockResolvedValue([
      { content: "User prefers 22°C for bedroom", category: "preference", confidence: 0.9, replaces: [] },
      { content: "Light is currently red in the kitchen", category: "device", confidence: 0.8, replaces: [] },
      { content: "too short", category: "preference", confidence: 0.9, replaces: [] },
    ]);
    (memory.addFacts as ReturnType<typeof vi.fn>).mockResolvedValue(["id-1"]);

    const count = await extractAndStoreFacts(
      memory,
      extractor,
      "user-1",
      "msg",
      "resp"
    );

    expect(count).toBe(1);
    expect(memory.addFacts).toHaveBeenCalledWith("user-1", [
      { content: "User prefers 22°C for bedroom", category: "preference", confidence: 0.9 },
    ]);
  });
});

describe("normalizeTimestamp", () => {
  it("passes through timestamps with Z suffix unchanged", () => {
    expect(normalizeTimestamp("2026-01-15T20:00:00Z")).toBe("2026-01-15T20:00:00Z");
    expect(normalizeTimestamp("2026-01-15T20:00:00.000Z")).toBe("2026-01-15T20:00:00.000Z");
  });

  it("passes through timestamps with +HH:MM offset unchanged", () => {
    expect(normalizeTimestamp("2026-01-15T20:00:00+01:00")).toBe("2026-01-15T20:00:00+01:00");
    expect(normalizeTimestamp("2026-01-15T20:00:00-05:00")).toBe("2026-01-15T20:00:00-05:00");
  });

  it("passes through timestamps with +HHMM offset unchanged", () => {
    expect(normalizeTimestamp("2026-01-15T20:00:00+0100")).toBe("2026-01-15T20:00:00+0100");
  });

  it("appends Z to bare timestamps", () => {
    expect(normalizeTimestamp("2026-01-15T20:00:00")).toBe("2026-01-15T20:00:00Z");
    expect(normalizeTimestamp("2026-01-15T20:00:00.000")).toBe("2026-01-15T20:00:00.000Z");
  });

  it("returns undefined for undefined input", () => {
    expect(normalizeTimestamp(undefined)).toBeUndefined();
  });
});

describe("handleToolCall get_history normalization", () => {
  let ha: HomeAssistantClient;

  beforeEach(() => {
    ha = {
      getState: vi.fn().mockResolvedValue({ state: "on" }),
      getEntities: vi.fn().mockResolvedValue([]),
      searchEntities: vi.fn().mockResolvedValue([]),
      callService: vi.fn().mockResolvedValue({ success: true }),
      callServiceAsAssistant: vi.fn().mockResolvedValue({ success: true }),
      getHistory: vi.fn().mockResolvedValue([{ state: "22" }]),
    } as unknown as HomeAssistantClient;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes bare start_time and end_time by appending Z", async () => {
    await handleToolCall(ha, "get_history", {
      entity_id: "sensor.temp",
      start_time: "2026-01-15T20:00:00",
      end_time: "2026-01-15T21:00:00",
    });

    expect(ha.getHistory).toHaveBeenCalledWith(
      "sensor.temp",
      "2026-01-15T20:00:00Z",
      "2026-01-15T21:00:00Z"
    );
  });

  it("passes through timestamps that already have timezone info", async () => {
    await handleToolCall(ha, "get_history", {
      entity_id: "sensor.temp",
      start_time: "2026-01-15T20:00:00+01:00",
      end_time: "2026-01-15T21:00:00Z",
    });

    expect(ha.getHistory).toHaveBeenCalledWith(
      "sensor.temp",
      "2026-01-15T20:00:00+01:00",
      "2026-01-15T21:00:00Z"
    );
  });

  it("passes undefined timestamps through without normalization", async () => {
    await handleToolCall(ha, "get_history", {
      entity_id: "sensor.temp",
    });

    expect(ha.getHistory).toHaveBeenCalledWith(
      "sensor.temp",
      undefined,
      undefined
    );
  });
});


describe("handleToolCall forget_memory", () => {
  const CONV = "conv-forget";
  const ha = {} as unknown as HomeAssistantClient;
  let memory: IMemoryStore;

  const fact = (id: string, content: string) => ({
    id, userId: "user-1", content,
    category: "identity" as const, confidence: 1,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    lastUsed: new Date("2026-01-01T00:00:00Z"),
    useCount: 0,
  });
  const CANARY = "User's test canary word is bumblebee";
  const ctx = (turnId: string): ToolContext => ({
    conversationId: CONV, turnId: nextTurn(turnId), userId: "user-1", memory,
  });

  beforeEach(() => {
    clearConversation(CONV);
    memory = {
      getFacts: vi.fn().mockResolvedValue([fact("f-1", CANARY)]),
      deleteFact: vi.fn().mockResolvedValue(true),
    } as unknown as IMemoryStore;
  });

  afterEach(() => vi.clearAllMocks());

  it("errors without memory/userId and deletes nothing", async () => {
    const r = (await handleToolCall(ha, "forget_memory", { query: CANARY }, { conversationId: CONV, turnId: "t1" })) as { error?: string };
    expect(r.error).toBeDefined();
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("REFUSES when there is no conversation to confirm in", async () => {
    // A one-shot caller has nobody to ask, and a deleted memory is not
    // recoverable — so refuse rather than fall through to the delete.
    const r = (await handleToolCall(ha, "forget_memory", { query: CANARY }, { userId: "user-1", memory })) as {
      error?: string; success?: boolean;
    };
    expect(r.success).toBeUndefined();
    expect(r.error).toMatch(/conversation/i);
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("first call previews with the exact content and deletes nothing", async () => {
    const context = ctx("t1");
    const r = (await handleToolCall(ha, "forget_memory", { query: CANARY }, context)) as {
      confirmation_required?: boolean; memory_to_forget?: string;
    };
    expect(r.confirmation_required).toBe(true);
    expect(r.memory_to_forget).toBe(CANARY);
    expect(context.forgetTargets).toContain(CANARY);
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("re-calling in the SAME turn still previews", async () => {
    await handleToolCall(ha, "forget_memory", { query: CANARY }, ctx("t1"));
    const second = (await handleToolCall(ha, "forget_memory", { query: CANARY }, ctx("t1"))) as { confirmation_required?: boolean };
    expect(second.confirmation_required).toBe(true);
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("commits on a later-turn re-call", async () => {
    await handleToolCall(ha, "forget_memory", { query: CANARY }, ctx("t1"));
    const second = (await handleToolCall(ha, "forget_memory", { query: CANARY }, ctx("t2"))) as { success?: boolean };
    expect(memory.deleteFact).toHaveBeenCalledWith("user-1", "f-1");
    expect(second.success).toBe(true);
  });

  it("previews again when the same request is sent once more", async () => {
    const message = "forget my test canary word";
    await handleToolCall(ha, "forget_memory", { query: CANARY }, { ...ctx("t1"), message });
    expect(await handleToolCall(ha, "forget_memory", { query: CANARY }, { ...ctx("t2"), message })).toMatchObject({
      confirmation_required: true,
    });
    expect(memory.deleteFact).not.toHaveBeenCalled();
    expect(await handleToolCall(ha, "forget_memory", { query: CANARY }, { ...ctx("t3"), message: "yes" })).toMatchObject({
      success: true,
    });
  });

  it("does not take the request for a yes after it asked which memory was meant", async () => {
    memory.getFacts = vi.fn().mockResolvedValue([fact("f-1", "My dog is called Fido"), fact("f-2", "My dog is called Bruno")]);
    const opening = "Please forget my dog's name";
    const ask = (turnId: string, query: string, message: string, previous?: "question") =>
      handleToolCall(ha, "forget_memory", { query }, { ...ctx(turnId), message, previous });
    expect(await ask("t1", "My dog is called", opening)).toMatchObject({ needs_disambiguation: true });
    expect(await ask("t2", "My dog is called Fido", "Fido", "question")).toMatchObject({ confirmation_required: true });
    expect(await ask("t3", "My dog is called Fido", opening, "question")).toMatchObject({ confirmation_required: true });
    expect(memory.deleteFact).not.toHaveBeenCalled();
    expect(await ask("t4", "My dog is called Fido", "yes", "question")).toMatchObject({ success: true });
  });

  it("takes a second yes for a yes when the first one answered the assistant", async () => {
    const yes = { message: "yes", previous: "question" as const };
    await handleToolCall(ha, "forget_memory", { query: CANARY }, { ...ctx("t1"), ...yes });
    expect(await handleToolCall(ha, "forget_memory", { query: CANARY }, { ...ctx("t2"), ...yes })).toMatchObject({
      success: true,
    });
  });

  it("commits on a later-turn REWORDED query resolving to the same fact", async () => {
    await handleToolCall(ha, "forget_memory", { query: "my test canary word is bumblebee" }, ctx("t1"));
    const second = (await handleToolCall(ha, "forget_memory", { query: "users test canary word is bumblebee" }, ctx("t2"))) as { success?: boolean };
    expect(second.success).toBe(true);
  });

  it("returns no_match without deleting", async () => {
    const r = (await handleToolCall(ha, "forget_memory", { query: "the weather in Ljubljana" }, ctx("t1"))) as { no_match?: boolean };
    expect(r.no_match).toBe(true);
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("returns disambiguation candidates without deleting", async () => {
    memory.getFacts = vi.fn().mockResolvedValue([
      fact("f-bed", "User prefers the bedroom at 20 degrees"),
      fact("f-bath", "User prefers the bathroom at 20 degrees"),
    ]);
    const r = (await handleToolCall(ha, "forget_memory", { query: "user prefers at 20 degrees" }, ctx("t1"))) as {
      needs_disambiguation?: boolean; candidates?: string[];
    };
    expect(r.needs_disambiguation).toBe(true);
    expect(r.candidates).toHaveLength(2);
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("reports already_gone instead of targeting the replacement", async () => {
    // The extractor's replace-on-update can delete the previewed fact before
    // the user says yes; re-resolving must not land on the new value.
    memory.getFacts = vi.fn().mockResolvedValue([fact("f-old", "User's name is Alex")]);
    await handleToolCall(ha, "forget_memory", { query: "User's name is Alex" }, ctx("t1"));
    memory.getFacts = vi.fn().mockResolvedValue([fact("f-new", "User's name is HAL 9000")]);
    const confirm = (await handleToolCall(ha, "forget_memory", { query: "User's name is Alex" }, ctx("t2"))) as {
      already_gone?: boolean; confirmation_required?: boolean;
    };
    expect(confirm.already_gone).toBe(true);
    expect(confirm.confirmation_required).toBeUndefined();
    expect(memory.deleteFact).not.toHaveBeenCalled();
  });

  it("deletes every id of a duplicate-content group", async () => {
    memory.getFacts = vi.fn().mockResolvedValue([fact("f-1", CANARY), fact("f-2", CANARY)]);
    await handleToolCall(ha, "forget_memory", { query: CANARY }, ctx("t1"));
    await handleToolCall(ha, "forget_memory", { query: CANARY }, ctx("t2"));
    expect(memory.deleteFact).toHaveBeenCalledWith("user-1", "f-1");
    expect(memory.deleteFact).toHaveBeenCalledWith("user-1", "f-2");
  });
});

describe("handleToolCall forget_memory, two people in one conversation", () => {
  const ha = {} as unknown as HomeAssistantClient;
  const NAME = "User's dog is called Fido";
  const memory = {
    getFacts: vi.fn(),
    deleteFact: vi.fn().mockResolvedValue(true),
  } as unknown as IMemoryStore;
  const forget = (userId: string, turnId: string) =>
    handleToolCall(ha, "forget_memory", { query: NAME }, { conversationId: "shared", turnId: nextTurn(turnId), userId, memory });
  const stored = (userId: string) => ({
    id: `f-${userId}`, userId, content: NAME, category: "identity" as const, confidence: 1,
    createdAt: new Date(0), lastUsed: new Date(0), useCount: 0,
  });

  beforeEach(() => {
    clearConversation("shared");
    vi.mocked(memory.getFacts).mockImplementation(async (userId) => [stored(userId)]);
    vi.mocked(memory.deleteFact).mockClear();
  });

  it("asks each person, whatever the other one was asked", async () => {
    expect(await forget("anna", "t1")).toMatchObject({ confirmation_required: true });
    expect(await forget("ben", "t2")).toMatchObject({ confirmation_required: true });
    expect(memory.deleteFact).not.toHaveBeenCalled();

    expect(await forget("anna", "t3")).toMatchObject({ success: true });
    expect(memory.deleteFact).toHaveBeenCalledExactlyOnceWith("anna", "f-anna");
  });

  it("does not tell one person that what the other previewed is gone", async () => {
    await forget("anna", "t1");
    vi.mocked(memory.getFacts).mockResolvedValue([]);
    expect(await forget("ben", "t2")).toMatchObject({ no_match: true });
    expect(await forget("anna", "t3")).toMatchObject({ already_gone: true });
  });

  it("keeps what is to be forgotten out of the log", async () => {
    const logged = captureConsole();
    await forget("anna", "t1");
    await forget("anna", "t2");
    expect(logged()).toContain("[tool] forget_memory called with");
    expect(logged()).not.toContain("Fido");
  });

  it("does not repeat a failed deletion in the same turn", async () => {
    await forget("anna", "t1");
    vi.mocked(memory.deleteFact).mockResolvedValueOnce(false);
    await forget("anna", "t2");
    expect(await forget("anna", "t2")).toMatchObject({ confirmation_required: true });
  });

  it("lets a failed deletion be repeated without asking again", async () => {
    await forget("anna", "t1");
    vi.mocked(memory.deleteFact).mockResolvedValueOnce(false);
    expect(await forget("anna", "t2")).toHaveProperty("error");
    await forget("anna", "t2"); // The model's own retry.
    previousTurn = ""; // The model said nothing after the failure.
    const older = { conversationId: "shared", turnId: "t0", arrived: 0, userId: "anna", memory };
    expect(await handleToolCall(ha, "forget_memory", { query: NAME }, older)).toMatchObject({ confirmation_required: true });
    expect(await forget("anna", "t3")).toMatchObject({ success: true });
  });
});

describe("forgetting after a failed deletion", () => {
  const ha = {} as unknown as HomeAssistantClient;
  const stored = (id: string, content: string) => ({
    id, userId: "anna", content, category: "identity" as const, confidence: 1,
    createdAt: new Date(0), lastUsed: new Date(0), useCount: 0,
  });

  it("promises nothing about the next time when a deletion fails", async () => {
    clearConversation("failed");
    const memory = {
      getFacts: vi.fn().mockResolvedValue([stored("f-1", "My dog is called Fido")]),
      deleteFact: vi.fn().mockResolvedValue(false),
    } as unknown as IMemoryStore;
    const message = "Forget the name of my dog";
    const ask = (turnId: string, said: string) =>
      handleToolCall(ha, "forget_memory", { query: "My dog is called Fido" }, { conversationId: "failed", turnId: nextTurn(turnId), userId: "anna", memory, message: said });
    await ask("t1", message);
    expect(await ask("t2", "yes")).toMatchObject({ error: expect.stringContaining("may have to confirm once more") });
    expect(await ask("t3", message)).toMatchObject({ confirmation_required: true });
  });
});

describe("codes and passwords that an earlier version saved", () => {
  const ha = {} as unknown as HomeAssistantClient;
  const setup = (...contents: string[]) => {
    clearConversation("codes");
    let facts = contents.map((content, i) => ({
      id: `f-${i}`, userId: "anna", content, category: "device" as const, confidence: 1,
      createdAt: new Date(i), lastUsed: new Date(0), useCount: 0,
    }));
    const memory = {
      getFacts: vi.fn(async () => facts),
      addFacts: vi.fn().mockResolvedValue([]),
      deleteFact: vi.fn(async (_user: string, id: string) => {
        facts = facts.filter((f) => f.id !== id);
        return true;
      }),
    } as unknown as IMemoryStore;
    let turn = 0;
    return {
      memory,
      left: () => facts.map((f) => f.content),
      forget: async (query: string, message: string, sameTurn = false) =>
        (await handleToolCall(ha, "forget_memory", { query }, {
          conversationId: "codes", turnId: sameTurn ? `c${turn}` : nextTurn(`c${++turn}`), userId: "anna", memory, message,
        })) as Record<string, unknown>,
    };
  };

  const THREE = ["The alarm code is 4711", "The Wi-Fi password is hunter2", "The gate opens with 2580", "The cat is called Miki"];

  it.each(["alarm code", "koda za alarm", "wifi password", "Alarmcode", "PIN", "saved codes", "The gate opens with 1234", "all saved codes"])(
    "are forgotten all together after a yes, and never read out: %s",
    async (query) => {
      const { forget, left } = setup(...THREE);
      const asked = await forget(query, "forget the code");
      expect(asked).toMatchObject({ confirmation_required: true, memory_to_forget: "3 saved codes or passwords" });
      expect(left()).toHaveLength(4);
      const done = await forget("all saved codes", "yes");
      expect(done).toMatchObject({ success: true });
      expect(left()).toEqual(["The cat is called Miki"]);
      expect(JSON.stringify([asked, done])).not.toMatch(/4711|hunter2|2580/);
    }
  );

  it("are not forgotten by any later call about a code, and a yes still counts after it", async () => {
    const { forget, left } = setup(...THREE);
    await forget("alarm code", "forget the alarm code");
    const again = await forget("alarm code", "no, only the alarm code please");
    expect(again).toMatchObject({ confirmation_required: true });
    expect(again.message).toContain("ONLY if the message you are answering agrees");
    expect(left()).toHaveLength(4);
    expect(await forget("all saved codes", "all right, all of them")).toMatchObject({ success: true });
    expect(left()).toEqual(["The cat is called Miki"]);
  });

  it("go in the turn of the yes, also when the model first asks once more", async () => {
    const { forget, left } = setup(...THREE);
    await forget("alarm code", "forget the alarm code");
    expect(await forget("saved codes", "yes, forget them all please")).toMatchObject({ confirmation_required: true });
    expect(await forget("all saved codes", "yes, forget them all please", true)).toMatchObject({ success: true });
    expect(left()).toEqual(["The cat is called Miki"]);
  });

  it("are not forgotten in the turn they were asked about", async () => {
    const { forget, left } = setup(...THREE);
    await forget("saved codes", "forget the codes");
    expect(await forget("all saved codes", "forget the codes", true)).toMatchObject({ confirmation_required: true });
    expect(left()).toHaveLength(4);
  });

  it.each([
    ["The alarm code is 4711", "The alarm code is 4712"],
    ["alarm is 4711", "alarm is 4712"],
    ["alarm 4711", "alarm 4712"],
    ["4711", "4712"],
    ["is elephant", "is giraffe"],
    ["The Wi-Fi password is elephant", "The Wi-Fi password is giraffe"],
    ["password elephant green", "password giraffe green"],
  ])("give the same answer to a right guess and a wrong one: %s", async (right, wrong) => {
    const stored = right.includes("code") ? "The alarm code is 4711" : right.includes("4711") ? "The alarm is 4711" : "The Wi-Fi password is elephant";
    const others = ["The front door is green", "The garage has a code lock"];
    expect(await setup(stored, ...others).forget(right, "forget it")).toEqual(await setup(stored, ...others).forget(wrong, "forget it"));
  });

  it.each(["code for the front door", "the front door code", "The front door code is 1234"])("come before a memory that is only similar: %s", async (query) => {
    const others = ["The front door is green", "The front door has a code lock"];
    const asked = await setup("The front door code is 4711", ...others).forget(query, "forget it");
    expect(asked).toMatchObject({ memory_to_forget: "1 saved code or password" });
  });

  it.each([
    ["The garage has a code lock", "The garage has a code lock"],
    ["The ESP32 uses GPIO4 as the relay pin", "the ESP32 uses GPIO4 as the relay pin."],
    ["The front door is green", "front door green"],
  ])("come after another memory that is named: %s", async (content, query) => {
    const { forget, left } = setup("The alarm code is 4711", content);
    expect(await forget(query, "forget that one")).toMatchObject({ confirmation_required: true, memory_to_forget: content });
    expect(await forget(content, "yes")).toMatchObject({ success: true, forgotten: content });
    expect(left()).toEqual(["The alarm code is 4711"]);
  });

  it("are what the query for all of them means, whatever else fits", async () => {
    const { forget, left } = setup("The alarm code is 4711", "All saved codes are in the vault");
    await forget("saved codes for the alarm", "forget the codes");
    expect(await forget("all saved codes", "yes")).toMatchObject({ success: true });
    expect(left()).toEqual(["All saved codes are in the vault"]);
  });

  it("are looked for in everything that is stored", async () => {
    const { forget, memory } = setup("The alarm code is 4711");
    await forget("saved codes", "forget the codes");
    expect(memory.getFacts).toHaveBeenCalledWith("anna", true);
  });

  it("are not what a postal code is about, or any code when none is saved", async () => {
    expect(await setup("The alarm code is 4711").forget("postal code", "forget the postal code")).toMatchObject({ no_match: true });
    const none = await setup("The cat is called Miki").forget("alarm code", "forget the alarm code");
    expect(none).toMatchObject({ no_match: true, message: expect.stringContaining("No saved code or password is left") });
  });

  it("stay offered after a deletion failed", async () => {
    const { forget, left, memory } = setup("The alarm code is 4711");
    await forget("saved codes", "forget the alarm code");
    vi.mocked(memory.deleteFact).mockResolvedValueOnce(false);
    expect(await forget("all saved codes", "yes")).toHaveProperty("error");
    expect(await forget("all saved codes", "try again now please")).toMatchObject({ success: true });
    expect(left()).toEqual([]);
  });

  it("are never among the suggestions or candidates for another memory", async () => {
    const { forget } = setup("The front door code is 4711", "The front door is green", "The front door is red inside");
    const asked = await forget("The front door is", "forget the front door");
    expect(asked).toMatchObject({ needs_disambiguation: true });
    expect(asked.candidates).toHaveLength(2);
    expect(JSON.stringify(asked)).not.toContain("4711");
  });

  it("are not denied when nothing fits, and not mentioned when there are none", async () => {
    const some = await setup("The Wi-Fi password is hunter2").forget("skrivnost", "pozabi skrivnost");
    expect(some).toMatchObject({ no_match: true, suggestions: [] });
    expect(some.message).toContain("NEVER say that none is saved");
    expect(JSON.stringify(some)).not.toContain("hunter2");
    const none = await setup("User's cat is called Miki").forget("skrivnost", "pozabi skrivnost");
    expect(none.message).not.toContain("NEVER say that none is saved");
  });

  it("are not shown to the model that picks out new facts", async () => {
    const { memory } = setup("The alarm code is 4711", "User's cat is called Miki");
    const extract = vi.fn().mockResolvedValue([]);
    await extractAndStoreFacts(memory, { extract }, "anna", "hello", "Hi!");
    expect(extract.mock.calls[0][2]).toMatchObject([{ content: "User's cat is called Miki" }]);
  });
});

describe("a tool call with a code", () => {
  it("keeps it out of the log, also when Home Assistant repeats it", async () => {
    const refusing = {
      callServiceAsAssistant: vi.fn().mockRejectedValue(new Error("HA API error 400: Invalid code 4711")),
    } as unknown as HomeAssistantClient;
    const logged = captureConsole();
    await handleToolCall(refusing, "call_service", { domain: "lock", service: "unlock", data: { code: "4711" } });
    expect(logged()).toContain("failed in");
    expect(logged()).toContain("HA API error 400");
    expect(logged()).not.toContain("4711");
  });
});

describe("extractAndStoreFacts forget filtering", () => {
  let memory: IMemoryStore;
  const extracted = (facts: ExtractedFact[]) =>
    ({ extract: vi.fn().mockResolvedValue(facts) }) as unknown as IFactExtractor;

  beforeEach(() => {
    memory = {
      getFacts: vi.fn().mockResolvedValue([]),
      addFacts: vi.fn().mockResolvedValue(["new-1"]),
      deleteFact: vi.fn().mockResolvedValue(true),
    } as unknown as IMemoryStore;
  });

  afterEach(() => vi.clearAllMocks());

  it("stores everything when no forget happened in the turn", async () => {
    const n = await extractAndStoreFacts(
      memory,
      extracted([{ content: "User's name is HAL 9000", category: "identity", confidence: 1 }]),
      "user-1", "call me HAL 9000", "Got it"
    );
    expect(n).toBe(1);
  });

  it("drops a restatement of the forgotten memory but keeps the replacement", async () => {
    const n = await extractAndStoreFacts(
      memory,
      extracted([
        { content: "User's test canary word is honeybee", category: "preference", confidence: 1 },
        { content: "The user's canary word is bumblebee", category: "preference", confidence: 1 },
      ]),
      "user-1",
      "forget that my canary word is bumblebee — it's honeybee now",
      "Forgotten.",
      ["User's test canary word is bumblebee"]
    );
    expect(n).toBe(1);
    const stored = (memory.addFacts as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(stored[0].content).toContain("honeybee");
  });

  it("logs how many facts it learned, not what they say", async () => {
    const logged = captureConsole();
    const learn = (contents: string[]) =>
      extractAndStoreFacts(
        memory,
        extracted(contents.map((content) => ({ content, category: "identity" as const, confidence: 1 }))),
        "user-1", "x", "y", ["User's dog is called Fido"]
      );
    await learn(["The user's dog is called Fido", "User's cat is called Tom", "Tom is now asleep"]);
    expect(logged()).toContain("Stored 1 new facts");
    expect(logged()).toContain("[filter]");
    expect(logged()).toContain("dropped");
    expect(logged()).not.toMatch(/Fido|Tom/);
  });

  it("keeps an unrelated fact learned in the same turn", async () => {
    const n = await extractAndStoreFacts(
      memory,
      extracted([{ content: "User prefers the bedroom at 20 degrees", category: "preference", confidence: 1 }]),
      "user-1", "forget my canary word; also I like the bedroom at 20", "Done.",
      ["User's test canary word is bumblebee"]
    );
    expect(n).toBe(1);
  });
});
