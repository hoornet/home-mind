/**
 * Periodic cleanup of conversation history that has been kept long enough.
 * It leaves the facts alone: what is worth remembering is decided before a fact
 * is learned, and a stored one goes only when it is replaced or forgotten.
 */

import type { IConversationStore } from "../memory/types.js";

export interface CleanupResult {
  conversationsDeleted: number;
}

export class MemoryCleanupJob {
  private timer: NodeJS.Timeout | null = null;
  private initialDelay: NodeJS.Timeout | null = null;

  constructor(
    private conversations: IConversationStore,
    private intervalHours: number
  ) {}

  /**
   * Start the periodic cleanup. First run after 30s delay, then every intervalHours.
   * No-op if intervalHours is 0 (disabled).
   */
  start(): void {
    if (this.intervalHours <= 0) {
      console.log("[cleanup] Cleanup disabled (interval = 0)");
      return;
    }

    // The longest a timer can wait: Node takes anything above for 1 ms.
    const hours = Math.min(this.intervalHours, 596);
    const intervalMs = hours * 60 * 60 * 1000;

    console.log(`[cleanup] Cleanup scheduled every ${hours}h`);

    // Initial run after 30s (let server fully start)
    this.initialDelay = setTimeout(() => {
      this.runOnce().catch((err) => {
        console.error("[cleanup] Initial cleanup failed:", err);
      });

      // Then repeat on interval
      this.timer = setInterval(() => {
        this.runOnce().catch((err) => {
          console.error("[cleanup] Periodic cleanup failed:", err);
        });
      }, intervalMs);
    }, 30_000);
  }

  stop(): void {
    if (this.initialDelay) {
      clearTimeout(this.initialDelay);
      this.initialDelay = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runOnce(): Promise<CleanupResult> {
    const result: CleanupResult = { conversationsDeleted: 0 };

    try {
      result.conversationsDeleted = await this.conversations.cleanupOldConversations();
    } catch (err) {
      console.error("[cleanup] Failed to clean old conversations:", err);
    }

    console.log(`[cleanup] Done: ${result.conversationsDeleted} stale conversation messages removed`);

    return result;
  }
}
