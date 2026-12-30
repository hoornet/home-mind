/**
 * Memory Store Interface
 *
 * Common interface for long-term fact/memory backends (Shodh, etc.)
 * Conversation history is handled separately by IConversationStore.
 */

import type { Fact, FactCategory } from "./types.js";

export interface IMemoryStore {
  // Fact operations
  /**
   * What is stored, codes from before 0.22.11 included, so not for the model:
   * the first hundred, or everything with `all`.
   */
  getFacts(userId: string, all?: boolean): Promise<Fact[]>;
  /** What the model may see: never a fact that gives a code or password (`givesSecret`). */
  getFactsWithinTokenLimit(userId: string, maxTokens: number): Promise<Fact[]>;
  addFact(
    userId: string,
    content: string,
    category: FactCategory,
    confidence?: number
  ): Promise<string>;
  addFacts(
    userId: string,
    facts: { content: string; category: FactCategory; confidence?: number }[]
  ): Promise<string[]>;
  factExists(userId: string, content: string): Promise<boolean>;
  addFactIfNew(
    userId: string,
    content: string,
    category: FactCategory,
    confidence?: number
  ): Promise<string | null>;
  deleteFact(userId: string, factId: string): Promise<boolean>;
  clearUserFacts(userId: string): Promise<number>;
  getFactCount(userId: string): Promise<number>;

  // Lifecycle
  isHealthy(): Promise<boolean>;
  close(): void;
}
