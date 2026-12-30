import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ShodhMemoryClient, ShodhMemoryStore } from "./shodh-client.js";
import type { FactCategory } from "./types.js";

// Mock fetch globally
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

describe("ShodhMemoryClient", () => {
  let client: ShodhMemoryClient;

  beforeEach(() => {
    client = new ShodhMemoryClient({
      baseUrl: "http://localhost:3030",
      apiKey: "test-api-key",
    });
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("isHealthy", () => {
    it("returns true when health endpoint responds", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: "healthy" }),
      });

      const result = await client.isHealthy();

      expect(result).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/health",
        expect.objectContaining({
          method: "GET",
          headers: expect.objectContaining({
            "X-API-Key": "test-api-key",
          }),
        })
      );
    });

    it("returns false when health endpoint fails", async () => {
      mockFetch.mockRejectedValueOnce(new Error("Connection refused"));

      const result = await client.isHealthy();

      expect(result).toBe(false);
    });

    it("returns false when health endpoint returns non-ok status", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () => "Internal Server Error",
      });

      const result = await client.isHealthy();

      expect(result).toBe(false);
    });
  });

  describe("remember", () => {
    it("stores a memory and returns the id", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "mem-123", success: true }),
      });

      const id = await client.remember(
        "user-1",
        "User prefers 20°C",
        "preference",
        0.9
      );

      expect(id).toBe("mem-123");
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/remember",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            user_id: "user-1",
            content: "User prefers 20°C",
            memory_type: "Preference",
            importance: 0.9,
            tags: ["preference", "home-mind"],
          }),
        })
      );
    });

    it("maps category to correct Shodh memory type", async () => {
      const categoryMappings: [FactCategory, string][] = [
        ["baseline", "Observation"],
        ["preference", "Preference"],
        ["identity", "Context"],
        ["device", "Context"],
        ["pattern", "Observation"],
        ["correction", "Learning"],
      ];

      for (const [category, expectedType] of categoryMappings) {
        mockFetch.mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "mem-123", success: true }),
        });

        await client.remember("user-1", "test", category);

        const lastCall = mockFetch.mock.calls[mockFetch.mock.calls.length - 1];
        const body = JSON.parse(lastCall[1].body);
        expect(body.memory_type).toBe(expectedType);
      }
    });
  });

  describe("recall", () => {
    it("retrieves memories and converts to Fact format", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          memories: [
            {
              id: "mem-123",
              experience: {
                content: "User prefers 20°C",
                memory_type: "Preference",
                tags: ["preference", "home-mind"],
              },
              importance: 0.8,
              created_at: "2026-01-25T10:00:00Z",
              score: 0.95,
            },
          ],
          count: 1,
        }),
      });

      const facts = await client.recall("user-1", "temperature", 10);

      expect(facts).toHaveLength(1);
      expect(facts[0]).toMatchObject({
        id: "mem-123",
        userId: "user-1",
        content: "User prefers 20°C",
        category: "preference",
        confidence: 0.8,
      });
      expect(facts[0].createdAt).toBeInstanceOf(Date);
    });

    it("sends correct query to API", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories: [], count: 0 }),
      });

      await client.recall("user-1", "bedroom temperature", 5);

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/recall",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            user_id: "user-1",
            query: "bedroom temperature",
            limit: 5,
          }),
        })
      );
    });

    it("uses default query when none provided", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories: [], count: 0 }),
      });

      await client.recall("user-1");

      const lastCall = mockFetch.mock.calls[0];
      const body = JSON.parse(lastCall[1].body);
      expect(body.query).toBe("all memories");
    });
  });

  describe("reinforce", () => {
    it("sends reinforce request with correct format", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories_processed: 2 }),
      });

      await client.reinforce("user-1", ["mem-1", "mem-2"]);

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/reinforce",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            user_id: "user-1",
            ids: ["mem-1", "mem-2"],
            outcome: "positive",
          }),
        })
      );
    });
  });

  describe("rememberBatch", () => {
    it("sends batch remember request with correct format", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          created: 2,
          failed: 0,
          memory_ids: ["mem-1", "mem-2"],
          errors: [],
        }),
      });

      const ids = await client.rememberBatch("user-1", [
        { content: "User prefers 20°C", category: "preference", confidence: 0.9 },
        { content: "User's name is Jure", category: "identity" },
      ]);

      expect(ids).toEqual(["mem-1", "mem-2"]);
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/remember/batch",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            user_id: "user-1",
            memories: [
              {
                content: "User prefers 20°C",
                memory_type: "Preference",
                importance: 0.9,
                tags: ["preference", "home-mind"],
              },
              {
                content: "User's name is Jure",
                memory_type: "Context",
                importance: 0.8,
                tags: ["identity", "home-mind"],
              },
            ],
          }),
        })
      );
    });

    it("logs warning when some memories fail", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          created: 1,
          failed: 1,
          memory_ids: ["mem-1"],
          errors: ["duplicate content"],
        }),
      });

      const ids = await client.rememberBatch("user-1", [
        { content: "Fact A", category: "preference" },
        { content: "Fact B", category: "identity" },
      ]);

      expect(ids).toEqual(["mem-1"]);
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });

  describe("recallByTags", () => {
    it("calls /api/recall/tags with home-mind tag", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          memories: [
            {
              id: "mem-1",
              experience: { content: "Test fact", memory_type: "Preference", tags: ["preference", "home-mind"] },
              importance: 0.8,
              created_at: "2026-01-25T10:00:00Z",
            },
          ],
          count: 1,
        }),
      });

      const facts = await client.recallByTags("user-1", 25);

      expect(facts).toHaveLength(1);
      expect(facts[0].content).toBe("Test fact");
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/recall/tags",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            user_id: "user-1",
            tags: ["home-mind"],
            limit: 25,
          }),
        })
      );
    });
  });

  describe("errors", () => {
    afterEach(() => vi.useRealTimers());

    // Error answers can quote stored memories, and these messages reach the log and the API.
    it.each([
      [
        "an error answer",
        { ok: false, status: 503, text: async () => '{"code":"STORAGE_ERROR","message":"secret text"}' },
        "Shodh API error 503 (STORAGE_ERROR)",
      ],
      [
        "an answer that isn't JSON",
        { ok: true, json: async () => JSON.parse("secret text") },
        "Shodh's answer is not valid JSON",
      ],
    ])("doesn't pass on the text of %s", async (_name, answer, message) => {
      vi.useFakeTimers();
      mockFetch.mockResolvedValue(answer);
      const result = client.list("user-1").catch((err) => err.message);
      await vi.runAllTimersAsync();
      expect(await result).toBe(message);
      mockFetch.mockReset();
    });

    it.each([{ success: false }, {}, null])("doesn't take %j for a deleted memory", async (answer) => {
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => answer });
      await expect(client.forget("user-1", "mem-123")).rejects.toThrow("did not delete");
    });
  });

  describe("forget", () => {
    it("sends forget request with correct format", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      });

      await client.forget("user-1", "mem-123");

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/forget/mem-123?user_id=user-1",
        expect.objectContaining({
          method: "DELETE",
        })
      );
    });
  });
});

describe("ShodhMemoryStore", () => {
  let store: ShodhMemoryStore;

  beforeEach(() => {
    store = new ShodhMemoryStore({
      baseUrl: "http://localhost:3030",
      apiKey: "test-api-key",
    });
    mockFetch.mockReset();
  });

  describe("getFacts", () => {
    it("retrieves facts for a user", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          memories: [
            {
              id: "mem-1",
              experience: {
                content: "Fact 1",
                memory_type: "Context",
                tags: ["identity"],
              },
              importance: 0.5,
              created_at: "2026-01-25T10:00:00Z",
            },
          ],
          count: 1,
        }),
      });

      const facts = await store.getFacts("user-1");

      expect(facts).toHaveLength(1);
      expect(facts[0].content).toBe("Fact 1");
    });
  });

  describe("getFactsWithinTokenLimit", () => {
    it("limits facts to token budget", async () => {
      // Create facts with known content lengths
      const memories = [
        { id: "1", experience: { content: "Short", memory_type: "Context", tags: [] }, importance: 0.5, created_at: "2026-01-25T10:00:00Z" },
        { id: "2", experience: { content: "A".repeat(100), memory_type: "Context", tags: [] }, importance: 0.5, created_at: "2026-01-25T10:00:00Z" },
        { id: "3", experience: { content: "B".repeat(100), memory_type: "Context", tags: [] }, importance: 0.5, created_at: "2026-01-25T10:00:00Z" },
      ];

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories, count: 3 }),
      });

      // Mock the reinforce call
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories_processed: 1 }),
      });

      // 50 tokens * 4 chars = 200 chars max
      // "Short" = 5 chars = ~2 tokens
      // 100 chars = 25 tokens
      // Should fit: Short + first 100-char = ~27 tokens
      const facts = await store.getFactsWithinTokenLimit("user-1", 50);

      expect(facts.length).toBeLessThanOrEqual(2);
    });

    it("reads everything only when asked to", async () => {
      mockFetch.mockResolvedValue({ ok: true, json: async () => ({ memories: [], count: 0 }) });
      await store.getFacts("user-1");
      await store.getFacts("user-1", true);
      expect(mockFetch.mock.calls.map((c) => JSON.parse(c[1].body as string).limit)).toEqual([100, 10_000]);
    });

    it("leaves out codes and passwords, also when it counts and reinforces", async () => {
      const memory = (id: string, content: string) => ({
        id, experience: { content, memory_type: "Context", tags: [] }, importance: 0.5, created_at: "2026-01-25T10:00:00Z",
      });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories: [memory("code", "The alarm code is 4711"), memory("cat", "The cat is Miki")], count: 2 }),
      });
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ memories_processed: 1 }) });

      // Room for one of the two.
      const facts = await store.getFactsWithinTokenLimit("user-1", 6);
      expect(facts.map((f) => f.content)).toEqual(["The cat is Miki"]);
      expect(JSON.parse(mockFetch.mock.calls[1][1].body as string).ids).toEqual(["cat"]);
    });

    it("reinforces retrieved facts", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          memories: [
            { id: "mem-1", experience: { content: "Test", memory_type: "Context", tags: [] }, importance: 0.5, created_at: "2026-01-25T10:00:00Z" },
          ],
          count: 1,
        }),
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ memories_processed: 1 }),
      });

      await store.getFactsWithinTokenLimit("user-1", 100);

      // Wait for async reinforce
      await new Promise((r) => setTimeout(r, 10));

      // Check that reinforce was called
      const reinforceCall = mockFetch.mock.calls.find(
        (call) => call[0].includes("/api/reinforce")
      );
      expect(reinforceCall).toBeDefined();
    });

    it("sends ids and tags to Shodh, never anything else", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          memories: [
            { id: "tag-1", experience: { content: "Tag fact", memory_type: "Context", tags: ["preference"] }, importance: 0.5, created_at: "2026-01-25T10:00:00Z" },
          ],
          count: 1,
        }),
      });
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ memories_processed: 1 }) });

      await store.getFactsWithinTokenLimit("user-1", 1000);

      const sent = mockFetch.mock.calls.map((c) => [
        (c[0] as string).replace("http://localhost:3030", ""),
        JSON.parse(c[1].body as string),
      ]);
      expect(sent).toEqual([
        ["/api/recall/tags", { user_id: "user-1", tags: ["home-mind"], limit: 100 }],
        ["/api/reinforce", { user_id: "user-1", ids: ["tag-1"], outcome: "positive" }],
      ]);
    });
  });

  describe("entries that are not our facts", () => {
    const FACT = { id: "fact", tags: ["preference", "home-mind", "bedroom"] };
    const LEFTOVER = { id: "leftover", tags: ["bedroom"] };

    type Entry = { id?: string; tags?: unknown; experience?: { tags?: unknown } };

    /** A Shodh that really holds entries per user and really deletes them. */
    function fakeShodh(users: Record<string, Entry[]>, broken: string[] = []) {
      mockFetch.mockImplementation(async (url: string, init: { method: string; body?: string }) => {
        const { pathname, searchParams } = new URL(url);
        const reply = (body: unknown) => ({ ok: true, json: async () => body });
        // Timeouts are the one failure the client does not retry.
        const fail = () => Promise.reject(new DOMException("too slow", "AbortError"));
        const [, , call, arg, rest] = pathname.split("/").map(decodeURIComponent);
        if (rest === undefined && init.method === "GET" && call === "users") return reply(Object.keys(users));
        if (rest === undefined && init.method === "GET" && call === "list") {
          if (broken.includes(arg)) return fail();
          // Like Shodh 0.2.0: never more than 1000, with the real number in `total`.
          const limit = Math.min(1000, Number(searchParams.get("limit") ?? 100));
          return reply({ memories: users[arg].slice(0, limit), total: users[arg].length });
        }
        if (init.method === "POST" && call === "recall" && arg === "tags") {
          const { user_id, limit } = JSON.parse(init.body!);
          if (limit > 10_000) return { ok: false, status: 400, text: async () => "" };
          const tagged = users[user_id].filter((m) => Array.isArray(m.tags) && m.tags.includes("home-mind"));
          return reply({ memories: tagged.slice(0, limit), count: tagged.length });
        }
        if (rest === undefined && init.method === "DELETE" && call === "forget") {
          if (broken.includes(arg)) return fail();
          const user = searchParams.get("user_id")!;
          users[user] = users[user].filter((m) => m.id !== arg);
          return reply({ success: true });
        }
        throw new Error(`unexpected request ${init.method} ${url}`);
      });
      return users;
    }

    const dedicated = () =>
      new ShodhMemoryStore({ baseUrl: "http://localhost:3030", apiKey: "k", dedicated: true });

    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
      warn.mockRestore();
      mockFetch.mockReset();
    });

    it("removes them for every user and keeps the facts", async () => {
      const shodh = fakeShodh({ default: [FACT, LEFTOVER], "ana/1?x": [LEFTOVER, FACT] });
      await dedicated().removeForeignEntries();
      expect(shodh).toEqual({ default: [FACT], "ana/1?x": [FACT] });
    });

    it.each([
      ["no tags", [{ id: "a" }]],
      ["tags that are not a list", [{ id: "a", tags: "bedroom" }]],
      ["a tag that is not text", [{ id: "a", tags: [null] }]],
      ["the same id listed as ours too", [{ id: "a", tags: [] }, { id: "a", tags: ["home-mind"] }]],
      ["the same id in an unclear entry", [{ id: "a", tags: ["home-mind", null] }, { id: "a", tags: [] }]],
      ["our tag one level down", [{ id: "a", tags: [], experience: { tags: ["home-mind"] } }]],
    ])("leaves an entry alone when it is unclear whose it is: %s", async (_name, entries) => {
      const shodh = fakeShodh({ default: [...entries] });
      await dedicated().removeForeignEntries();
      expect(shodh.default).toEqual(entries);
    });

    it("goes on to the next user when one can't be read", async () => {
      const shodh = fakeShodh({ bad: [LEFTOVER], good: [LEFTOVER, FACT] }, ["bad"]);
      await dedicated().removeForeignEntries();
      expect(shodh).toEqual({ bad: [LEFTOVER], good: [FACT] });
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("says so when an entry could not be removed", async () => {
      fakeShodh({ default: [LEFTOVER] }, ["leftover"]);
      await dedicated().removeForeignEntries();
      expect(String(warn.mock.calls)).toContain("1 entries could not be checked or removed");
    });

    it("touches nothing on a Shodh that may be shared", async () => {
      fakeShodh({ default: [FACT, LEFTOVER] });
      await store.removeForeignEntries();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    /** More entries than Shodh puts in one list. */
    const many = (prefix: string, tags: string[]) =>
      Array.from({ length: 1200 }, (_, i) => ({ id: `${prefix}${i}`, tags }));

    it("removes them past the thousand Shodh lists at once", async () => {
      const shodh = fakeShodh({ default: [...many("old", []), FACT] });
      await dedicated().removeForeignEntries();
      expect(shodh.default).toEqual([FACT]);
      expect(warn).not.toHaveBeenCalled();
    });

    it("says so when facts fill the list and the rest can't be checked", async () => {
      const shodh = fakeShodh({ default: [...many("fact", ["home-mind"]), LEFTOVER] });
      await dedicated().removeForeignEntries();
      expect(shodh.default).toHaveLength(1201);
      expect(String(warn.mock.calls)).toContain("201 entries could not be checked or removed");
    });

    it("clears a whole memory, however large and leftovers included", async () => {
      const shodh = fakeShodh({ default: [...many("old", []), ...many("fact", ["home-mind"])], ana: [FACT] });
      expect(await dedicated().clearUserFacts("default")).toBe(1200);
      expect(shodh).toEqual({ default: [], ana: [FACT] });
    });

    it("finds our facts behind a thousand entries of other tools", async () => {
      const theirs = many("theirs", []);
      const shodh = fakeShodh({ default: [...theirs, ...many("fact", ["home-mind"])] });
      expect(await store.clearUserFacts("default")).toBe(1200);
      expect(shodh.default).toEqual(theirs);
    });

    it("clears more facts than Shodh returns at once, on a Shodh that may be shared", async () => {
      const facts = Array.from({ length: 10_001 }, (_, i) => ({ id: `fact${i}`, tags: ["home-mind"] }));
      const shodh = fakeShodh({ default: [LEFTOVER, ...facts] });
      expect(await store.clearUserFacts("default")).toBe(10_001);
      expect(shodh.default).toEqual([LEFTOVER]);
    });

    it("stops with an error when Shodh keeps returning facts it says are deleted", async () => {
      const facts = Array.from({ length: 10_000 }, (_, i) => ({ id: `fact${i}`, tags: ["home-mind"] }));
      mockFetch.mockImplementation(async (url: string) => ({
        ok: true,
        json: async () => (url.includes("/api/forget/") ? { success: true } : { memories: facts, count: facts.length }),
      }));
      await expect(store.clearUserFacts("default")).rejects.toThrow("10000 stored memories");
    });

    it("clears only our facts on a Shodh that may be shared", async () => {
      const theirs = { id: "theirs", tags: "other-home-mind-backup" };
      const shodh = fakeShodh({ default: [FACT, LEFTOVER, theirs] });
      expect(await store.clearUserFacts("default")).toBe(1);
      expect(shodh.default).toEqual([LEFTOVER, theirs]);
    });

    it("clears unclear entries too when the whole memory goes", async () => {
      const shodh = fakeShodh({ default: [FACT, { id: "a" }, { id: "b", tags: ["home-mind", null] }] });
      await dedicated().clearUserFacts("default");
      expect(shodh.default).toEqual([]);
    });

    it("doesn't report a memory as cleared when an entry has no id to delete it by", async () => {
      fakeShodh({ default: [FACT, { tags: ["home-mind"] }] });
      await expect(dedicated().clearUserFacts("default")).rejects.toThrow("1 stored memories");
    });

    it("doesn't report a memory as cleared when a fact is still there", async () => {
      fakeShodh({ default: [FACT] }, ["fact"]);
      await expect(dedicated().clearUserFacts("default")).rejects.toThrow("1 stored memories");
    });
  });

  describe("addFact", () => {
    it("adds a fact and returns id", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "new-mem-id", success: true }),
      });

      const id = await store.addFact("user-1", "New fact", "preference");

      expect(id).toBe("new-mem-id");
    });
  });

  describe("addFacts (batch)", () => {
    it("uses single remember for one fact", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "mem-1", success: true }),
      });

      const ids = await store.addFacts("user-1", [
        { content: "Single fact", category: "preference" },
      ]);

      expect(ids).toEqual(["mem-1"]);
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/remember",
        expect.objectContaining({ method: "POST" })
      );
    });

    it("uses batch remember for multiple facts", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          created: 2,
          failed: 0,
          memory_ids: ["mem-1", "mem-2"],
          errors: [],
        }),
      });

      const ids = await store.addFacts("user-1", [
        { content: "Fact A", category: "preference" },
        { content: "Fact B", category: "identity" },
      ]);

      expect(ids).toEqual(["mem-1", "mem-2"]);
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/remember/batch",
        expect.objectContaining({ method: "POST" })
      );
    });

    it("returns empty array for empty input", async () => {
      const ids = await store.addFacts("user-1", []);
      expect(ids).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe("deleteFact", () => {
    it("deletes a fact and returns true", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      });

      const result = await store.deleteFact("user-1", "mem-to-delete");

      expect(result).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3030/api/forget/mem-to-delete?user_id=user-1",
        expect.objectContaining({
          method: "DELETE",
        })
      );
    });

    it("returns false when forget fails", async () => {
      mockFetch.mockRejectedValueOnce(new Error("API error"));

      const result = await store.deleteFact("user-1", "nonexistent");

      expect(result).toBe(false);
    });
  });

});

describe("Integration tests (requires running Shodh)", () => {
  const SHODH_URL = process.env.SHODH_TEST_URL || "http://localhost:3030";
  const SHODH_API_KEY = process.env.SHODH_TEST_API_KEY || "";

  // Skip if no API key configured
  const describeIfShodh = SHODH_API_KEY ? describe : describe.skip;

  describeIfShodh("ShodhMemoryClient integration", () => {
    let client: ShodhMemoryClient;

    beforeEach(() => {
      // Restore real fetch for integration tests
      vi.unstubAllGlobals();
      client = new ShodhMemoryClient({
        baseUrl: SHODH_URL,
        apiKey: SHODH_API_KEY,
      });
    });

    afterEach(() => {
      // Re-stub fetch for other tests
      vi.stubGlobal("fetch", mockFetch);
    });

    it("can check health", async () => {
      const healthy = await client.isHealthy();
      expect(healthy).toBe(true);
    });

    it("can remember and recall", async () => {
      const testUser = `test-user-${Date.now()}`;
      const testContent = `Integration test memory ${Date.now()}`;

      // Remember
      const id = await client.remember(testUser, testContent, "preference");
      expect(id).toBeTruthy();

      // Recall
      const facts = await client.recall(testUser, testContent, 10);
      expect(facts.length).toBeGreaterThan(0);
      expect(facts.some((f) => f.content === testContent)).toBe(true);

      // Cleanup
      await client.forget(testUser, id);
    });
  });
});
