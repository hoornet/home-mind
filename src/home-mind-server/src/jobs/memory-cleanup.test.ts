import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryCleanupJob } from "./memory-cleanup.js";
import type { IConversationStore } from "../memory/types.js";

// The job gets the conversations only, so it has no way to touch a stored fact.
describe("MemoryCleanupJob", () => {
  const cleanupOldConversations = vi.fn();
  const job = (hours: number) =>
    new MemoryCleanupJob({ cleanupOldConversations } as unknown as IConversationStore, hours);

  beforeEach(() => {
    vi.useFakeTimers();
    cleanupOldConversations.mockReset().mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does nothing when the interval is 0", () => {
    job(0).start();
    vi.advanceTimersByTime(60_000);
    expect(cleanupOldConversations).not.toHaveBeenCalled();
  });

  it("removes old conversations and says how many", async () => {
    cleanupOldConversations.mockReturnValue(5);
    expect(await job(6).runOnce()).toEqual({ conversationsDeleted: 5 });
    // Without an age of its own: the stores keep a day.
    expect(cleanupOldConversations).toHaveBeenCalledExactlyOnceWith();
  });

  it("runs 30 seconds after the start and then on the interval, until stopped", async () => {
    const running = job(6);
    running.start();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(cleanupOldConversations).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cleanupOldConversations).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(cleanupOldConversations).toHaveBeenCalledTimes(2);
    running.stop();
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(cleanupOldConversations).toHaveBeenCalledTimes(2);
  });

  it("does not run nonstop on an interval longer than a timer can wait", async () => {
    const running = job(1000);
    running.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(cleanupOldConversations).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 ** 31);
    expect(cleanupOldConversations).toHaveBeenCalledTimes(2);
    running.stop();
  });

  it("survives a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    cleanupOldConversations.mockRejectedValue(new Error("disk"));
    expect(await job(6).runOnce()).toEqual({ conversationsDeleted: 0 });
  });
});
