import { describe, it, expect, beforeEach } from "vitest";
import {
  isConfirmed,
  recordPreview,
  pendingIdentities,
  clearIdentity,
  clearConversation,
} from "./forget-confirmations.js";

describe("forget confirmations", () => {
  const conv = "conv-1";
  const other = "conv-2";
  const USER = "user-1";
  const FACT = "user s test canary word is bumblebee";

  beforeEach(() => {
    clearConversation(conv);
    clearConversation(other);
  });

  it("confirms in a LATER turn after a recorded preview", () => {
    recordPreview(conv, USER, FACT, "turn-1");
    expect(isConfirmed(conv, USER, FACT, "turn-2")).toBe(true);
  });

  it("does NOT confirm in the same turn the preview was recorded", () => {
    recordPreview(conv, USER, FACT, "turn-1");
    expect(isConfirmed(conv, USER, FACT, "turn-1")).toBe(false);
  });

  it("does NOT confirm without a prior preview", () => {
    expect(isConfirmed(conv, USER, FACT, "turn-2")).toBe(false);
  });

  it("is single-use — confirming consumes the preview", () => {
    recordPreview(conv, USER, FACT, "turn-1");
    expect(isConfirmed(conv, USER, FACT, "turn-2")).toBe(true);
    expect(isConfirmed(conv, USER, FACT, "turn-3")).toBe(false);
  });

  it("does NOT confirm a DIFFERENT memory than the one previewed", () => {
    recordPreview(conv, USER, FACT, "turn-1");
    expect(isConfirmed(conv, USER, "user s name is alex", "turn-2")).toBe(false);
  });

  it("keeps several memories pending at once, each independently confirmable", () => {
    recordPreview(conv, USER, "fact one", "turn-1");
    recordPreview(conv, USER, "fact two", "turn-1");
    expect(isConfirmed(conv, USER, "fact one", "turn-2")).toBe(true);
    expect(isConfirmed(conv, USER, "fact two", "turn-2")).toBe(true);
  });

  it("does not leak across conversations", () => {
    recordPreview(conv, USER, FACT, "turn-1");
    expect(isConfirmed(other, USER, FACT, "turn-2")).toBe(false);
  });

  it("counts a yes only for the person whose memory was previewed", () => {
    recordPreview(conv, USER, FACT, "turn-1");
    expect(isConfirmed(conv, "user-2", FACT, "turn-2")).toBe(false);
    expect(pendingIdentities(conv, "user-2")).toEqual([]);
    clearIdentity(conv, "user-2", FACT);
    expect(isConfirmed(conv, USER, FACT, "turn-2")).toBe(true);
  });

  it("keeps ids apart whatever they contain", () => {
    for (const sep of ["/", "\u0000", '","', " "]) {
      recordPreview("a", `b${sep}c`, FACT, "turn-1");
      expect(isConfirmed(`a${sep}b`, "c", FACT, "turn-2")).toBe(false);
      clearConversation("a");
    }
  });

  it("reports pending identities and lets one be cleared", () => {
    recordPreview(conv, USER, "fact one", "turn-1");
    recordPreview(conv, USER, "fact two", "turn-1");
    expect(pendingIdentities(conv, USER).sort()).toEqual(["fact one", "fact two"]);

    clearIdentity(conv, USER, "fact one");
    expect(pendingIdentities(conv, USER)).toEqual(["fact two"]);
    expect(isConfirmed(conv, USER, "fact one", "turn-2")).toBe(false);
  });

  it("reports no pending identities for an untouched conversation", () => {
    expect(pendingIdentities(other, USER)).toEqual([]);
  });
});
