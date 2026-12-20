/**
 * Server-enforced confirmation gate for forgetting a memory.
 *
 * Deleting a memory is permanent, so it takes two calls in two different turns:
 * the first records a preview and acts on nothing, and only a later call — after
 * the user has actually replied — commits.
 *
 * Two constraints shape this, both learned the expensive way in the sibling
 * project rather than here:
 *
 *  - The conversation store persists only final user/assistant TEXT, never tool
 *    calls or their results. So a confirmation token handed back in a tool
 *    result cannot survive to the next turn — the model has nothing to echo.
 *
 *  - Comparing the tool's arguments across turns does not work either: the
 *    model rewords the same request freely between calls, so a payload
 *    comparison almost never matches and the assistant re-previews forever.
 *
 * Hence the identity used here is the RESOLVED fact's normalized content, which
 * the server derives itself (see memory/fact-resolution.ts) rather than
 * anything the model typed. Content and not the fact's id, because the fact
 * extractor can delete and re-add the same text under a fresh id between the
 * preview and the confirmation; an id would mismatch and loop, content matches.
 */

interface PendingPreview {
  conversationId: string;
  userId: string;
  identity: string;
  turnId: string;
  createdAt: number;
  /** When that turn ended with words of the model. What nobody was shown, nobody can have agreed to. */
  shownAt?: number;
}

/** A turn of the conversation, as far as it tells a yes from a request. */
export interface Turn {
  /** A nonce unique to this turn. */
  turnId: string;
  /** When the message came in, by `performance.now()`. */
  arrived?: number;
  message?: string;
  /** How the assistant's message before it ended up: nothing if the user opened the conversation. */
  previous?: "question" | "statement";
}

const TTL_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Keyed by conversation, person and identity: several memories can be pending
 * at once, and a yes counts only for the person whose memory was previewed.
 * Both ids come from the client, so the key keeps them apart whatever they hold.
 */
const pending = new Map<string, PendingPreview>();

const slotKey = (conversationId: string, userId: string, identity: string) =>
  JSON.stringify([conversationId, userId, identity]);

function pruneExpired(now: number): void {
  for (const [key, entry] of pending) {
    if (now - entry.createdAt > TTL_MS) pending.delete(key);
  }
  for (const [key, request] of requests) {
    if (now - request.at > TTL_MS) requests.delete(key);
  }
}

/** What was said, without case and punctuation: speech recognition varies both. */
function wording(message = ""): string {
  // Up and down again makes "Straße" and "STRASSE" the same.
  const text = message.normalize("NFKC").toUpperCase().toLowerCase();
  return text.match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? text.replace(/[\p{P}\p{C}\p{M}\s]/gu, "");
}

/** Nothing anyone can see or hear: spaces and invisible characters. */
export const isBlank = (text: string): boolean => !/[^\s\p{C}]/u.test(text);

/**
 * Whether this message can be the user's answer to the preview: it came after
 * the user saw it, and is not the request sent again.
 */
function answers(entry: PendingPreview, turn: Turn): boolean {
  if (entry.turnId === turn.turnId || entry.shownAt === undefined || saysNothingAbout(entry, turn)) return false;
  return !isRequest(entry.conversationId, turn);
}

/** An empty message, or one that came in before the preview was shown: the preview stays as it is. */
function saysNothingAbout(entry: PendingPreview, turn: Turn): boolean {
  if (entry.shownAt === undefined) return false;
  return (turn.arrived ?? Infinity) < entry.shownAt || (turn.message !== undefined && wording(turn.message) === "");
}

/**
 * What was said when something that needs a yes was asked for, by conversation
 * and wording: the same words again are the request sent once more, by a client
 * or an impatient user, also when the model had asked which one was meant or
 * had said nothing in between.
 *
 * But the user may have been answering already: "Reply yes to go on." "Yes."
 * makes the model call the tool, and the same "Yes." then has to count. So a
 * few words after a question are no request, and where it is unclear the user
 * is asked once more, not forever. Only what opened the conversation can't have
 * been an answer.
 */
interface Request {
  conversationId: string;
  /** The turn it was first said in. */
  turnId: string;
  /** It turned out to be a yes in that turn, so it may be one again. */
  wasYes: boolean;
  opening: boolean;
  /** The turn in which it was not taken for a yes. The next time it is. */
  refusedIn?: string;
  at: number;
}
const requests = new Map<string, Request>();

const requestKey = (conversationId: string, turn: Turn) => JSON.stringify([conversationId, wording(turn.message)]);

function requestsIn(conversationId: string): Request[] {
  return [...requests.values()].filter((request) => request.conversationId === conversationId);
}

/** Call when a tool that needs a yes is used, whether or not it gets as far as a preview. */
export function noteRequest(conversationId: string, turn: Turn): void {
  const now = Date.now();
  pruneExpired(now);
  // What was asked for stays known for as long as the user goes on about it.
  for (const request of requestsIn(conversationId)) request.at = now;
  const said = wording(turn.message);
  const known = requests.get(requestKey(conversationId, turn));
  if (said === "" || (known && (!known.wasYes || known.turnId === turn.turnId))) return;
  if (turn.previous === "question" && said.split(" ").length <= 3) return;
  noteMessage(conversationId, turn, false);
}

/** Something new was asked for or agreed to: whatever was said before gets asked about afresh. */
function noteMessage(conversationId: string, turn: Turn, wasYes: boolean): void {
  for (const request of requestsIn(conversationId)) request.refusedIn = undefined;
  const opening = turn.previous === undefined && !wasYes;
  const { turnId } = turn;
  requests.set(requestKey(conversationId, turn), { conversationId, turnId, wasYes, opening, at: Date.now() });
}

/** Whether this message, which came after the user was asked, is the request again rather than an answer. */
function isRequest(conversationId: string, turn: Turn): boolean {
  const known = requests.get(requestKey(conversationId, turn));
  if (!known || known.wasYes || known.turnId === turn.turnId) return false;
  if (known.opening) return true;
  known.refusedIn ??= turn.turnId;
  return known.refusedIn === turn.turnId;
}

/** Whether something previewed in this turn still has to be put to the user. */
export function hasUnshown(turnId: string): boolean {
  return [...pending.values()].some((entry) => entry.turnId === turnId && entry.shownAt === undefined);
}

/** A tool result the user has to answer: nothing has been done yet, so silence or "Done." would mislead. */
export function awaitsUser(result: unknown): boolean {
  const fields = (result ?? {}) as Record<string, unknown>;
  return Boolean(fields.confirmation_required || fields.needs_disambiguation || fields.no_match);
}

/**
 * The model answered in this turn. That it asked about what it previewed is
 * taken from the prompt; the wording, in any language, can't be checked here.
 */
export function markShown(turnId: string): void {
  for (const entry of pending.values()) if (entry.turnId === turnId) entry.shownAt ??= performance.now();
}

/**
 * True if this same memory was previewed for this person and conversation in an EARLIER
 * turn — meaning the user has since replied — and consume that preview.
 */
export function isConfirmed(
  conversationId: string,
  userId: string,
  identity: string,
  turn: Turn
): boolean {
  const key = slotKey(conversationId, userId, identity);
  const entry = pending.get(key);
  if (!entry) return false;
  if (Date.now() - entry.createdAt > TTL_MS) {
    pending.delete(key);
    return false;
  }
  // A later turn → a real user reply happened in between.
  if (answers(entry, turn)) {
    pending.delete(key);
    noteMessage(conversationId, turn, true);
    return true;
  }
  return false;
}

/** Record that a deletion was previewed and is awaiting the user's confirmation. */
export function recordPreview(
  conversationId: string,
  userId: string,
  identity: string,
  turn: Turn
): void {
  const key = slotKey(conversationId, userId, identity);
  const earlier = pending.get(key);
  // The model's own retry in the turn that failed (see rearm) changes nothing either.
  const failedInThisTurn = earlier?.turnId === turn.turnId && earlier.shownAt !== undefined;
  if (earlier && (failedInThisTurn || saysNothingAbout(earlier, turn))) return;
  noteRequest(conversationId, turn);
  pending.set(key, { conversationId, userId, identity, turnId: turn.turnId, createdAt: Date.now() });
}

/** The user has agreed already, but the deletion failed: a request that comes in from now on may go ahead. */
export function rearm(conversationId: string, userId: string, identity: string, turnId: string): void {
  pending.set(slotKey(conversationId, userId, identity), {
    conversationId,
    userId,
    identity,
    turnId,
    createdAt: Date.now(),
    shownAt: performance.now(),
  });
}

/**
 * Identities with a live preview for this person in this conversation.
 *
 * Used to notice that a previewed memory has since disappeared — the fact
 * extractor's replace-on-update path can delete it between the preview and the
 * user's "yes". Without this check the confirmation re-resolves against what is
 * left and can land on the REPLACEMENT, so the assistant offers to forget the
 * value the user just set.
 */
export function pendingIdentities(conversationId: string, userId: string): string[] {
  const now = Date.now();
  const found: string[] = [];
  for (const [key, entry] of pending) {
    if (entry.conversationId !== conversationId || entry.userId !== userId) continue;
    if (now - entry.createdAt > TTL_MS) {
      pending.delete(key);
      continue;
    }
    found.push(entry.identity);
  }
  return found;
}

/** Drop one pending preview (e.g. what it referred to is already gone). */
export function clearIdentity(conversationId: string, userId: string, identity: string): void {
  pending.delete(slotKey(conversationId, userId, identity));
}

/** Drop all of a conversation's pending previews. */
export function clearConversation(conversationId: string): void {
  for (const [key, entry] of pending) {
    if (entry.conversationId === conversationId) pending.delete(key);
  }
  for (const [key, request] of requests) {
    if (request.conversationId === conversationId) requests.delete(key);
  }
}
