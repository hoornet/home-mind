import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  isConfirmed,
  noteRequest,
  type Turn,
  markShown,
  recordPreview,
  pendingIdentities,
  clearIdentity,
  clearConversation,
} from "./forget-confirmations.js";

const turn = (turnId: string, rest: Partial<Turn> = {}): Turn => ({ turnId, ...rest });

/** A preview in a turn whose answer the user got to see. */
function previewed(...args: Parameters<typeof recordPreview>): void {
  recordPreview(...args);
  markShown(args[3].turnId);
}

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
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, USER, FACT, turn("turn-2"))).toBe(true);
  });

  it("does NOT confirm in the same turn the preview was recorded", () => {
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, USER, FACT, turn("turn-1"))).toBe(false);
  });

  it("does NOT confirm without a prior preview", () => {
    expect(isConfirmed(conv, USER, FACT, turn("turn-2"))).toBe(false);
  });

  it("is single-use — confirming consumes the preview", () => {
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, USER, FACT, turn("turn-2"))).toBe(true);
    expect(isConfirmed(conv, USER, FACT, turn("turn-3"))).toBe(false);
  });

  it("does not take a preview nobody was shown for a yes", () => {
    recordPreview(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, USER, FACT, turn("turn-2"))).toBe(false);
    markShown("turn-1");
    expect(isConfirmed(conv, USER, FACT, turn("turn-2"))).toBe(true);
  });
  const sent = (turnId: string, message: string, previous?: Turn["previous"], answered = true) => {
    noteRequest(conv, turn(turnId, { message, previous }));
    const confirmed = isConfirmed(conv, USER, FACT, turn(turnId, { message, previous }));
    // Twice: a model may call the tool again in the same turn.
    for (let call = 0; call < 2 && !confirmed; call++) recordPreview(conv, USER, FACT, turn(turnId, { message, previous }));
    if (answered) markShown(turnId);
    return confirmed;
  };

  it("never takes the request that opened the conversation for a yes", () => {
    for (const ask of ["Please do that thing now", "Pozabi moje ime", "🗑️", "Vergiss meine Straße", "Forget Caf\u00e9 Central now"]) {
      expect(sent("turn-1", ask)).toBe(false);
      expect(sent("turn-2", ask.normalize("NFD").toUpperCase(), "question")).toBe(false);
      expect(sent("turn-3", ask + "!", "question")).toBe(false);
      expect(sent("turn-4", "ja", "question")).toBe(true);
    }
    for (const trash of ["\u{1F5D1}\uFE0F", "\u{1F5D1}"]) {
      expect(sent(`turn-${trash}`, trash)).toBe(false);
    }
  });

  it("remembers what opened the conversation until the user was asked", () => {
    for (const between of [" ", "What happened?"]) {
      const ask = `Please forget it now ${between}`;
      expect(sent("turn-1", ask, undefined, false)).toBe(false);
      expect(sent("turn-2", between, "statement")).toBe(false);
      expect(sent("turn-3", ask, "question")).toBe(false);
      expect(sent("turn-4", "yes", "question")).toBe(true);
    }
  });

  it("keeps a later request in mind when an empty message comes in between", () => {
    const ask = "Please forget it now";
    expect(sent("turn-1", ask, "statement", false)).toBe(false);
    expect(sent("turn-2", " ", "statement")).toBe(false);
    expect(sent("turn-3", ask, "question")).toBe(false);
    expect(sent("turn-4", ask, "question")).toBe(true);
  });

  it("asks twice again once the request has been carried out", () => {
    const ask = "Please forget it now";
    for (const round of ["a", "b"]) {
      expect(sent(`${round}-1`, ask, "statement")).toBe(false);
      expect(sent(`${round}-2`, ask, "question")).toBe(false);
      expect(sent(`${round}-3`, "yes", "question")).toBe(true);
    }
  });

  it("keeps the request in mind while the user goes on about it", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const ask = "Please forget it now";
      for (const [turnId, message] of [["turn-1", ask], ["turn-2", "Which one?"], ["turn-3", ask]] as const) {
        expect(sent(turnId, message, turnId === "turn-1" ? undefined : "statement", turnId !== "turn-1")).toBe(false);
        vi.setSystemTime(Date.now() + 10 * 60 * 1000);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("knows a request that led to a question before it led to a preview", () => {
    for (const [ask, previous] of [["Please forget the dog's name", undefined], ["Please forget the other name", "statement"]] as const) {
      noteRequest(conv, turn("turn-1", { message: ask, previous }));
      expect(sent("turn-2", "Fido", "question")).toBe(false);
      expect(sent("turn-3", ask, "question")).toBe(false);
      expect(sent("turn-4", ask, "question")).toBe(previous !== undefined);
      clearConversation(conv);
    }
  });

  it("lets the same words agree to one thing after another", () => {
    const yes = "yes please do it";
    expect(sent("turn-1", "Please forget it now", "statement")).toBe(false);
    expect(sent("turn-2", yes, "question")).toBe(true);
    // The same turn goes on to preview the next thing.
    recordPreview(conv, USER, "another fact", turn("turn-2", { message: yes, previous: "question" }));
    markShown("turn-2");
    expect(isConfirmed(conv, USER, "another fact", turn("turn-3", { message: yes, previous: "question" }))).toBe(true);
  });

  it("keeps the requests of one preview apart when two end in silence", () => {
    const ask = "Please forget my Dublin address";
    recordPreview(conv, USER, "another fact", turn("turn-1", { message: "Forget my Paris address" }));
    expect(sent("turn-2", ask, "statement", false)).toBe(false);
    expect(sent("turn-3", " ", "statement")).toBe(false);
    expect(sent("turn-4", ask, "question")).toBe(false);
  });

  it("takes the same yes twice when the first one answered a question", () => {
    expect(sent("turn-1", "yes", "question")).toBe(false);
    expect(sent("turn-2", "Yes.", "question")).toBe(true);
  });

  it("asks once more, not forever, when the first yes was hard to tell from a request", () => {
    for (const [yes, previous] of [["yes", "statement"], ["yes please do it", "question"], ["yes please do it", "statement"]] as const) {
      expect(sent("turn-1", yes, previous)).toBe(false);
      expect(sent("turn-2", yes, "question")).toBe(false);
      expect(sent("turn-3", yes, "question")).toBe(true);
    }
  });

  it("takes nothing said for no answer", () => {
    previewed(conv, USER, FACT, turn("turn-1", { message: "Forget it" }));
    for (const nothing of [" ", "...", "\u200b"]) expect(sent("turn-2", nothing, "question")).toBe(false);
    // Nor does it wipe out what was asked.
    expect(sent("turn-3", "Forget it", "question")).toBe(false);
    expect(sent("turn-4", "yes", "question")).toBe(true);
  });

  it("keeps the question when a request from before it ends later", () => {
    const arrived = performance.now() - 1;
    previewed(conv, USER, FACT, turn("turn-2"));
    recordPreview(conv, USER, FACT, turn("turn-1", { arrived }));
    expect(isConfirmed(conv, USER, FACT, turn("turn-3", { message: "yes" }))).toBe(true);
  });

  it("takes a message that came in before the preview was shown for no answer", () => {
    const arrived = performance.now();
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, USER, FACT, turn("turn-2", { arrived: arrived - 1 }))).toBe(false);
    expect(isConfirmed(conv, USER, FACT, turn("turn-3", { arrived: performance.now() + 1 }))).toBe(true);
  });

  it("does NOT confirm a DIFFERENT memory than the one previewed", () => {
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, USER, "user s name is alex", turn("turn-2"))).toBe(false);
  });

  it("keeps several memories pending at once, each independently confirmable", () => {
    previewed(conv, USER, "fact one", turn("turn-1"));
    previewed(conv, USER, "fact two", turn("turn-1"));
    expect(isConfirmed(conv, USER, "fact one", turn("turn-2"))).toBe(true);
    expect(isConfirmed(conv, USER, "fact two", turn("turn-2"))).toBe(true);
  });

  it("does not leak across conversations", () => {
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(other, USER, FACT, turn("turn-2"))).toBe(false);
  });

  it("counts a yes only for the person whose memory was previewed", () => {
    previewed(conv, USER, FACT, turn("turn-1"));
    expect(isConfirmed(conv, "user-2", FACT, turn("turn-2"))).toBe(false);
    expect(pendingIdentities(conv, "user-2")).toEqual([]);
    clearIdentity(conv, "user-2", FACT);
    expect(isConfirmed(conv, USER, FACT, turn("turn-2"))).toBe(true);
  });

  it("keeps ids apart whatever they contain", () => {
    for (const sep of ["/", "\u0000", '","', " "]) {
      previewed("a", `b${sep}c`, FACT, turn("turn-1"));
      expect(isConfirmed(`a${sep}b`, "c", FACT, turn("turn-2"))).toBe(false);
      clearConversation("a");
    }
  });

  it("reports pending identities and lets one be cleared", () => {
    previewed(conv, USER, "fact one", turn("turn-1"));
    previewed(conv, USER, "fact two", turn("turn-1"));
    expect(pendingIdentities(conv, USER).sort()).toEqual(["fact one", "fact two"]);

    clearIdentity(conv, USER, "fact one");
    expect(pendingIdentities(conv, USER)).toEqual(["fact two"]);
    expect(isConfirmed(conv, USER, "fact one", turn("turn-2"))).toBe(false);
  });

  it("reports no pending identities for an untouched conversation", () => {
    expect(pendingIdentities(other, USER)).toEqual([]);
  });
});
