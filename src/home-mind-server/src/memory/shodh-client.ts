/**
 * Shodh Memory REST API Client
 *
 * Implements cognitive memory with Hebbian learning, natural decay,
 * and semantic search via Shodh Memory service.
 *
 * API: https://github.com/varun29ankuS/shodh-memory
 */

import type { Fact, FactCategory } from "./types.js";
import { givesSecret } from "../llm/log-input.js";

// Map our fact categories to Shodh memory types
const CATEGORY_TO_SHODH_TYPE: Record<FactCategory, string> = {
  baseline: "Observation",
  preference: "Preference",
  identity: "Context",
  device: "Context",
  pattern: "Observation",
  correction: "Learning",
};

// Reverse mapping for recall
const SHODH_TYPE_TO_CATEGORY: Record<string, FactCategory> = {
  Observation: "baseline",
  Preference: "preference",
  Context: "identity",
  Learning: "correction",
  Decision: "preference",
  Insight: "pattern",
  Error: "correction",
  Success: "pattern",
};

interface ShodhExperience {
  content: string;
  memory_type: string;
  tags: string[];
}

interface ShodhMemory {
  id: string;
  experience?: ShodhExperience;
  // Some endpoints return these flat, without the experience wrapper
  content?: string;
  memory_type?: string;
  tags?: string[];
  importance: number;
  created_at: string;
  last_accessed?: string;
  access_count?: number;
  score?: number;
}

interface ShodhRecallResponse {
  memories: ShodhMemory[];
  count: number;
}

interface ShodhRememberResponse {
  id: string;
  success: boolean;
}

interface ShodhBatchRememberResponse {
  created: number;
  failed: number;
  memory_ids: string[];
  errors: string[];
}

/** One entry of GET /api/list: everything stored for a user, tagged by us or not. */
export interface ShodhListedMemory {
  id: unknown;
  tags?: unknown;
  experience?: { tags?: unknown };
}

interface ShodhRecallByTagsResponse {
  memories: ShodhMemory[];
  count: number;
}

export interface ShodhConfig {
  baseUrl: string;
  apiKey: string;
  timeout?: number;
  /**
   * This Shodh belongs to this server alone, as in the add-on. Only then may
   * entries without our tag be removed: a Shodh shared with other tools holds
   * their memories too.
   */
  dedicated?: boolean;
}

/** Written on every fact this server has ever stored. */
const OWN_TAG = "home-mind";

/** The most /api/list returns (Shodh 0.2.0); without an explicit limit it stops at 100. */
const MAX_LISTED = 1000;

/** The highest limit /api/recall/tags accepts. */
const MAX_RECALLED = 10_000;

/**
 * The entries we can be sure are not facts of ours. Deleting can't be undone,
 * so anything unclear stays: an entry without a proper list of tags, and every
 * entry whose id also turns up in an unclear one or with our tag.
 */
export function foreignIds(listing: ShodhListedMemory[]): string[] {
  const foreign = new Set<unknown>();
  const keep = new Set<unknown>();
  for (const { id, tags, experience } of listing) {
    const all = [tags, experience?.tags ?? []];
    const clear = all.every((list) => Array.isArray(list) && list.every((tag) => typeof tag === "string"));
    (clear && !all.flat().includes(OWN_TAG) ? foreign : keep).add(id);
  }
  return [...foreign].filter((id): id is string => typeof id === "string" && id !== "" && !keep.has(id));
}

/** The error code Shodh sends along. Never the rest: it can hold stored memories. */
async function errorCode(response: Response): Promise<string> {
  const code = /"code"\s*:\s*"([A-Z_]+)"/.exec(await response.text());
  return code ? ` (${code[1]})` : "";
}

export class ShodhMemoryClient {
  private baseUrl: string;
  private apiKey: string;
  private timeout: number;

  constructor(config: ShodhConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, ""); // Remove trailing slash
    this.apiKey = config.apiKey;
    this.timeout = config.timeout || 60000; // 60s to handle Shodh cold start
  }

  private async request<T>(
    endpoint: string,
    method: "GET" | "POST" | "DELETE" = "GET",
    body?: unknown,
    retries: number = 3
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < retries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      try {
        const response = await fetch(`${this.baseUrl}${endpoint}`, {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": this.apiKey,
            "Connection": "keep-alive",
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Shodh API error ${response.status}${await errorCode(response)}`);
        }

        return (await response.json()) as T;
      } catch (err) {
        // A parse error quotes the answer, which can hold stored memories.
        lastError = err instanceof SyntaxError ? new Error("Shodh's answer is not valid JSON") : (err as Error);

        // Don't retry on abort (timeout)
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }

        // Retry on all fetch failures (connection issues, socket errors, DNS)
        if (attempt < retries - 1) {
          const delay = Math.min(500 * Math.pow(2, attempt), 3000);
          console.log(`Shodh request failed (attempt ${attempt + 1}/${retries}), retrying in ${delay}ms...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
      } finally {
        // Only now: the time limit covers reading the answer too.
        clearTimeout(timeoutId);
      }
    }

    throw lastError || new Error("Shodh request failed after retries");
  }

  /**
   * Check if Shodh service is healthy
   */
  async isHealthy(): Promise<boolean> {
    try {
      await this.request("/health", "GET");
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Store a fact in Shodh memory
   */
  async remember(
    userId: string,
    content: string,
    category: FactCategory,
    confidence: number = 0.8
  ): Promise<string> {
    const memoryType = CATEGORY_TO_SHODH_TYPE[category];

    const response = await this.request<ShodhRememberResponse>(
      "/api/remember",
      "POST",
      {
        user_id: userId,
        content,
        memory_type: memoryType,
        importance: confidence,
        tags: [category, OWN_TAG],
      }
    );

    return response.id;
  }

  /**
   * Recall memories using semantic search
   */
  async recall(
    userId: string,
    query?: string,
    limit: number = 50
  ): Promise<Fact[]> {
    const response = await this.request<ShodhRecallResponse>(
      "/api/recall",
      "POST",
      {
        user_id: userId,
        query: query || "all memories",
        limit,
      }
    );

    return response.memories.map((mem) => this.toFact(mem, userId));
  }

  /**
   * Store multiple facts in one batch call.
   * POST /api/remember/batch
   */
  async rememberBatch(
    userId: string,
    memories: { content: string; category: FactCategory; confidence?: number }[]
  ): Promise<string[]> {
    const batch = memories.map((m) => ({
      content: m.content,
      memory_type: CATEGORY_TO_SHODH_TYPE[m.category],
      importance: m.confidence ?? 0.8,
      tags: [m.category, OWN_TAG],
    }));

    const response = await this.request<ShodhBatchRememberResponse>(
      "/api/remember/batch",
      "POST",
      { user_id: userId, memories: batch }
    );

    if (response.failed > 0) {
      console.warn(`[shodh] Batch remember: ${response.created} created, ${response.failed} failed`);
    }

    return response.memory_ids;
  }

  /**
   * Recall memories by tags using Shodh's /api/recall/tags endpoint.
   */
  async recallByTags(userId: string, limit: number = 50): Promise<Fact[]> {
    const response = await this.request<ShodhRecallByTagsResponse>(
      "/api/recall/tags",
      "POST",
      { user_id: userId, tags: [OWN_TAG], limit }
    );

    return response.memories.map((mem) => this.toFact(mem, userId));
  }

  /** Every user id this Shodh holds anything for. */
  async listUsers(): Promise<string[]> {
    return this.request<string[]>("/api/users");
  }

  /**
   * What is stored for a user, including entries that are not our facts: the
   * first thousand, and how many more there are.
   */
  async list(userId: string): Promise<{ memories: ShodhListedMemory[]; more: number }> {
    const { memories, total } = await this.request<{ memories: ShodhListedMemory[]; total: number }>(
      `/api/list/${encodeURIComponent(userId)}?limit=${MAX_LISTED}`
    );
    if (!Array.isArray(memories) || typeof total !== "number") {
      throw new Error("Shodh returned no list of memories");
    }
    return { memories, more: Math.max(0, total - memories.length) };
  }

  /**
   * Reinforce memories (Hebbian learning - strengthens the connection)
   */
  async reinforce(userId: string, memoryIds: string[]): Promise<void> {
    await this.request("/api/reinforce", "POST", {
      user_id: userId,
      ids: memoryIds,
      outcome: "positive",
    });
  }

  /**
   * Forget a memory explicitly
   */
  async forget(userId: string, memoryId: string): Promise<void> {
    const response = await this.request<{ success?: boolean }>(
      `/api/forget/${encodeURIComponent(memoryId)}?user_id=${encodeURIComponent(userId)}`,
      "DELETE"
    );
    if (response?.success !== true) throw new Error("Shodh did not delete the memory");
  }

  /**
   * Convert Shodh memory to our Fact type.
   * Handles two response shapes: a nested `experience` object, and flat fields
   * (content, memory_type, tags at top level).
   */
  private toFact(mem: ShodhMemory, userId: string): Fact {
    const content = mem.experience?.content ?? mem.content ?? "";
    const tags = mem.experience?.tags ?? mem.tags ?? [];
    const memoryType = mem.experience?.memory_type ?? mem.memory_type ?? "";

    // Try to get category from tags
    let category: FactCategory = "preference";
    for (const tag of tags) {
      if (
        ["baseline", "preference", "identity", "device", "pattern", "correction"].includes(
          tag
        )
      ) {
        category = tag as FactCategory;
        break;
      }
    }

    // Fallback to mapping from memory_type
    if (memoryType in SHODH_TYPE_TO_CATEGORY) {
      category = SHODH_TYPE_TO_CATEGORY[memoryType];
    }

    return {
      id: mem.id,
      userId,
      content,
      category,
      confidence: mem.importance,
      createdAt: new Date(mem.created_at),
      lastUsed: mem.last_accessed ? new Date(mem.last_accessed) : new Date(mem.created_at),
      useCount: mem.access_count || 0,
    };
  }
}

/**
 * Memory store that uses Shodh for long-term facts and in-memory storage
 * for short-term conversation history. Shodh excels at semantic memory;
 * conversation state is transient and lost on restart (by design).
 */
export class ShodhMemoryStore {
  private shodh: ShodhMemoryClient;
  private dedicated: boolean;

  constructor(shodhConfig: ShodhConfig) {
    this.shodh = new ShodhMemoryClient(shodhConfig);
    this.dedicated = shodhConfig.dedicated ?? false;
  }

  /**
   * Check if Shodh is available
   */
  async isHealthy(): Promise<boolean> {
    return this.shodh.isHealthy();
  }

  /**
   * Get all facts for a user using semantic recall
   */
  async getFacts(userId: string, all = false): Promise<Fact[]> {
    return this.shodh.recallByTags(userId, all ? MAX_RECALLED : 100);
  }

  /**
   * The user's facts, as many as fit in the token limit.
   *
   * Only ids and tags go to Shodh here, never the user's message: long-term
   * memory holds the facts we store and nothing else. Don't add a call that
   * hands it the conversation.
   *
   * A code or password that an earlier version saved stays out: what the model
   * sees it can say to whoever is talking to it.
   */
  async getFactsWithinTokenLimit(userId: string, maxTokens: number): Promise<Fact[]> {
    const facts = (await this.shodh.recallByTags(userId, 100)).filter((fact) => !givesSecret(fact.content));

    // Trim to token budget (rough 4-char/token estimate)
    const result: Fact[] = [];
    let tokenCount = 0;
    const charsPerToken = 4;

    for (const fact of facts) {
      const factTokens = Math.ceil(fact.content.length / charsPerToken);
      if (tokenCount + factTokens > maxTokens) break;
      result.push(fact);
      tokenCount += factTokens;
    }

    // Reinforce retrieved facts (Hebbian learning) - batch operation
    if (result.length > 0) {
      const ids = result.map((f) => f.id);
      this.shodh.reinforce(userId, ids).catch(() => {
        // Non-critical, ignore errors
      });
    }

    return result;
  }

  /**
   * Add a new fact
   */
  async addFact(
    userId: string,
    content: string,
    category: FactCategory,
    confidence: number = 0.8
  ): Promise<string> {
    return this.shodh.remember(userId, content, category, confidence);
  }

  /**
   * Add multiple facts in a single batch call
   */
  async addFacts(
    userId: string,
    facts: { content: string; category: FactCategory; confidence?: number }[]
  ): Promise<string[]> {
    if (facts.length === 0) return [];
    if (facts.length === 1) {
      const f = facts[0];
      const id = await this.addFact(userId, f.content, f.category, f.confidence);
      return [id];
    }
    return this.shodh.rememberBatch(userId, facts);
  }

  /**
   * Check if a fact exists (semantic similarity check)
   * With Shodh, we rely on semantic deduplication
   */
  async factExists(userId: string, content: string): Promise<boolean> {
    const similar = await this.shodh.recall(userId, content, 5);
    // Check if any memory is very similar (this is approximate)
    return similar.some(
      (fact) =>
        fact.content.toLowerCase().includes(content.toLowerCase().slice(0, 50)) ||
        content.toLowerCase().includes(fact.content.toLowerCase().slice(0, 50))
    );
  }

  /**
   * Add fact if it doesn't already exist
   */
  async addFactIfNew(
    userId: string,
    content: string,
    category: FactCategory,
    confidence: number = 0.8
  ): Promise<string | null> {
    // Shodh handles deduplication via semantic similarity
    // We can just add and let it manage
    return this.addFact(userId, content, category, confidence);
  }

  /**
   * Delete a fact explicitly
   */
  async deleteFact(userId: string, factId: string): Promise<boolean> {
    try {
      await this.shodh.forget(userId, factId);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Clear a user's memory: every fact, however many, and on a dedicated Shodh
   * anything else stored under that user. Returns the number of facts deleted,
   * and throws if something could not be, so a caller never reports a memory as
   * cleared when it isn't.
   */
  async clearUserFacts(userId: string): Promise<number> {
    const tried = new Set<string>();
    let left: number;
    for (;;) {
      const facts = await this.shodh.recallByTags(userId, MAX_RECALLED);
      // Deleted a moment ago and still here: going on would never end.
      left = facts.filter((fact) => tried.has(fact.id)).length;
      if (left > 0) break;
      left = await this.deleteAll(userId, facts);
      for (const fact of facts) tried.add(fact.id);
      // A full answer means there can be more behind it.
      if (left > 0 || facts.length < MAX_RECALLED) break;
    }
    if (this.dedicated) left = (await this.deleteListed(userId, (listed) => listed)).left;
    if (left > 0) throw new Error(`${left} stored memories could not be deleted. Try again.`);
    return tried.size;
  }

  /**
   * Remove entries that are not facts we stored. Earlier versions could leave
   * some behind, out of reach of the memory list and of "forget". Does nothing
   * unless this Shodh is ours alone. Runs at every start, so whatever could not
   * be removed now is tried again at the next one.
   */
  async removeForeignEntries(): Promise<void> {
    if (!this.dedicated) return;
    let removed = 0;
    let left = 0;
    for (const userId of await this.shodh.listUsers()) {
      try {
        const result = await this.deleteListed(userId, (listed) => foreignIds(listed).map((id) => ({ id })));
        removed += result.deleted;
        left += result.left;
      } catch (err) {
        // One unreadable memory must not keep the others from being cleaned.
        console.warn(`[memory] Could not check one memory for leftovers: ${String(err)}`);
      }
    }
    if (removed > 0) console.log(`[memory] Removed ${removed} stored entries that are not facts`);
    if (left > 0) {
      console.warn(`[memory] ${left} entries could not be checked or removed; trying again at the next start`);
    }
  }

  /**
   * Delete what `pick` chooses from everything stored for a user. Shodh lists a
   * thousand entries at most, so this lists again for as long as deleting brings
   * further ones into view. `left` counts what could not be deleted or seen.
   */
  private async deleteListed(
    userId: string,
    pick: (listed: ShodhListedMemory[]) => { id: unknown }[]
  ): Promise<{ deleted: number; left: number }> {
    let deleted = 0;
    let moreBefore = Infinity;
    for (;;) {
      const { memories, more } = await this.shodh.list(userId);
      const picked = pick(memories);
      const failed = await this.deleteAll(userId, picked);
      deleted += picked.length - failed;
      if (more === 0 || more >= moreBefore) return { deleted, left: failed + more };
      moreBefore = more;
    }
  }

  /** Delete the given entries; returns how many could not be deleted. */
  private async deleteAll(userId: string, entries: { id: unknown }[]): Promise<number> {
    let failed = 0;
    for (const id of new Set(entries.map((entry) => entry.id))) {
      if (typeof id !== "string" || id === "" || !(await this.deleteFact(userId, id))) failed++;
    }
    return failed;
  }

  /**
   * Get fact count for a user
   */
  async getFactCount(userId: string): Promise<number> {
    const facts = await this.shodh.recallByTags(userId, 1000);
    return facts.length;
  }

  close(): void {
    // No resources to clean up for the Shodh HTTP client
  }
}
