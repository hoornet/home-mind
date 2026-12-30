import type { HomeAssistantClient } from "../ha/client.js";
import { summarizeHistory } from "./history-summary.js";
import { describeToolFailure, describeToolInput, givesSecret, namesCode } from "./log-input.js";
import type { IMemoryStore } from "../memory/interface.js";
import type { IFactExtractor } from "./interface.js";
import type { ExtractedFact } from "../memory/types.js";
import { forAssistant } from "../ha/assistant-view.js";
import { filterFacts } from "../memory/fact-patterns.js";
import type { Fact } from "../memory/types.js";
import {
  resolveForgetQuery,
  contentSimilarity,
  normalizeFactContent,
  looksLikeRelearn,
  type FactGroup,
  type ResolutionResult,
  MATCH_THRESHOLD,
  SUGGESTION_THRESHOLD,
} from "../memory/fact-resolution.js";
import {
  type Turn,
  isConfirmed,
  noteRequest,
  recordPreview,
  rearm,
  pendingIdentities,
  clearIdentity,
} from "./forget-confirmations.js";

/**
 * Per-request context for tools that need conversation continuity or the
 * requesting user's memory.
 *
 * Engines MUST create ONE ToolContext per chat() turn and pass that same
 * instance to every handleToolCall in the turn's tool loop — forget_memory
 * writes `forgetTargets` back onto it, and a fresh object per call would
 * silently drop them.
 */
export interface ToolContext extends Partial<Turn> {
  conversationId?: string;
  /** The requesting user — required for memory tools. */
  userId?: string;
  /** The memory store — required for memory tools. */
  memory?: IMemoryStore;
  /**
   * Memories this turn's forget_memory calls touched. Post-turn extraction
   * filters these out, so the "forget that X" exchange cannot teach X straight
   * back, while anything else said in the same breath is still learned.
   */
  forgetTargets?: string[];
}

/** Record a memory this turn's forget flow touched, so extraction won't re-learn it. */
function noteForgetTargets(ctx: ToolContext | undefined, ...contents: string[]): void {
  if (!ctx || contents.length === 0) return;
  ctx.forgetTargets = [...(ctx.forgetTargets ?? []), ...contents];
}

/**
 * Did the memory we previewed disappear before the user confirmed?
 *
 * The fact extractor's replace-on-update path can delete it in between. If so,
 * re-resolving the same request lands on whatever is most similar among the
 * survivors — typically the replacement — and the assistant ends up offering to
 * forget the value the user just set. The gate refuses to delete it (the
 * identity does not match), but proposing it at all is wrong: the user's
 * request has in fact already been carried out, so say so.
 */
function alreadyGoneResult(
  ctx: ToolContext,
  userId: string,
  query: string,
  facts: Fact[]
): Record<string, unknown> | null {
  const conversationId = ctx.conversationId;
  if (!conversationId) return null;
  const present = new Set(facts.map((f) => normalizeFactContent(f.content)));
  for (const identity of pendingIdentities(conversationId, userId)) {
    if (present.has(identity)) continue; // still there → ordinary confirm flow
    if (contentSimilarity(query, identity) < MATCH_THRESHOLD) continue; // unrelated pending forget
    clearIdentity(conversationId, userId, identity);
    noteForgetTargets(ctx, identity);
    return {
      already_gone: true,
      message:
        "That memory is no longer stored — it was removed after you previewed it (a newer fact replaced it). The user's request is ALREADY satisfied: tell them it is forgotten. Do NOT report a failure and do NOT offer to forget any other memory instead.",
    };
  }
  return null;
}

/** The confirmation gate's identity for the saved codes. No letters or digits, so it is never similar to a request. */
const SAVED_CODES = "***";
/** The query that forgets them, once the user has agreed to all of them. Any other query about a code only asks. */
const ALL_CODES = "all saved codes";

/**
 * What a forget request is about. Codes and passwords that an earlier version
 * saved are one thing to forget, all together: the assistant doesn't use them,
 * and since it never sees them, neither it nor the user could tell which is
 * meant. Another memory that fits at least as well comes first. `codes` is empty
 * when the request is not about them.
 */
function resolveForget(query: string, facts: Fact[]): { resolution: ResolutionResult; codes: Fact[] } {
  const codes = facts.filter((f) => givesSecret(f.content));
  const resolution = resolveForgetQuery(query, facts.filter((f) => !givesSecret(f.content)));
  if (codes.length === 0 || !isAboutCodes(query, codes, resolution)) return { resolution, codes: [] };
  const group: FactGroup = {
    content: codes.length === 1 ? "1 saved code or password" : `${codes.length} saved codes or passwords`,
    normalized: SAVED_CODES,
    ids: codes.map((f) => f.id),
  };
  return { resolution: { status: "match", group }, codes };
}

function isAboutCodes(query: string, codes: Fact[], other: ResolutionResult): boolean {
  if (normalizeFactContent(query) === ALL_CODES) return true;
  // Compared without the values: a right guess must not fit better than a wrong one.
  const nearest = Math.max(...codes.map((f) => contentSimilarity(withoutValues(query), withoutValues(f.content))));
  const best =
    other.status === "match" ? other.group.content
    : other.status === "ambiguous" ? other.candidates[0].content
    : other.suggestions[0];
  const otherFits = best === undefined ? 0 : contentSimilarity(query, best);
  if (other.status !== "none" && otherFits >= nearest) return false;
  return namesCode(query) || (nearest >= SUGGESTION_THRESHOLD && nearest > otherFits);
}

const withoutValues = (text: string): string => text.replace(/\S*\d\S*/g, " ");

/**
 * Normalize a timestamp to ensure it has timezone info.
 * If the timestamp lacks a Z suffix or ±HH:MM offset, append Z (UTC).
 */
export function normalizeTimestamp(ts: string | undefined): string | undefined {
  if (ts === undefined) return undefined;
  // Already has Z suffix or ±HH:MM / ±HHMM offset
  if (/Z$/i.test(ts) || /[+-]\d{2}:\d{2}$/.test(ts) || /[+-]\d{4}$/.test(ts)) {
    return ts;
  }
  return ts + "Z";
}

export async function handleToolCall(
  ha: HomeAssistantClient,
  toolName: string,
  input: Record<string, unknown>,
  ctx?: ToolContext
): Promise<unknown> {
  const start = Date.now();
  console.log(`[tool] ${toolName} called with: ${describeToolInput(toolName, input)}`);

  try {
    let result: unknown;

    switch (toolName) {
      // forAssistant: no credentials or coordinates, see ha/assistant-view.ts.
      case "get_state":
        result = forAssistant(await ha.getState(input.entity_id as string));
        break;

      case "get_entities":
        result = forAssistant(await ha.getEntities(input.domain as string | undefined));
        break;

      case "search_entities":
        result = forAssistant(await ha.searchEntities(input.query as string));
        break;

      case "call_service":
        result = forAssistant(
          await ha.callServiceAsAssistant(
            input.domain as string,
            input.service as string,
            input.entity_id as string | undefined,
            input.data as Record<string, unknown> | undefined
          )
        );
        break;

      case "get_history": {
        const startTime = normalizeTimestamp(input.start_time as string | undefined);
        const endTime = normalizeTimestamp(input.end_time as string | undefined);
        const entityId = input.entity_id as string;
        const history = await ha.getHistory(entityId, startTime, endTime);
        const unit = history.find((e) => e.attributes?.unit_of_measurement)?.attributes
          ?.unit_of_measurement;
        const summary = summarizeHistory(
          entityId,
          history,
          typeof unit === "string" ? unit : undefined
        );
        if (summary.kind === "raw") {
          console.log(`[tool] get_history ${entityId}: ${summary.points.length} readings`);
        } else {
          console.log(
            `[tool] get_history ${entityId}: ${history.length} readings → ` +
              `${summary.buckets.length} × ${summary.bucket_minutes}min ${summary.kind} buckets`
          );
        }
        result = forAssistant(summary);
        break;
      }

      case "forget_memory": {
        const query = (input.query as string | undefined)?.trim();
        if (!query) {
          result = { error: "forget_memory requires a 'query' — the exact text of the remembered fact." };
          break;
        }
        if (!ctx?.memory || !ctx?.userId) {
          result = { error: "Memory is not available for this request, so nothing can be forgotten." };
          break;
        }

        if (ctx.conversationId && ctx.turnId) noteRequest(ctx.conversationId, { ...ctx, turnId: ctx.turnId });
        const facts = await ctx.memory.getFacts(ctx.userId, true);

        // Was the memory we already previewed removed in the meantime? Then
        // this call is the user confirming something that has already happened.
        const gone = alreadyGoneResult(ctx, ctx.userId, query, facts);
        if (gone) {
          result = gone;
          break;
        }

        const { resolution, codes } = resolveForget(query, facts);

        if (resolution.status === "none") {
          noteForgetTargets(ctx, ...resolution.suggestions);
          result = {
            no_match: true,
            suggestions: resolution.suggestions,
            message:
              "No remembered fact matches that. NOTHING was deleted. Do NOT retry with reworded guesses. If the user was trying to change YOUR name or personality, that is not a stored memory and never will be — tell them it is set in the custom system prompt for this integration. If exactly one of 'suggestions' is clearly what they mean, call again with that suggestion's exact text (it will still only preview). Otherwise tell them you don't have that memory — never delete something merely similar." +
              (facts.some((f) => givesSecret(f.content))
                ? " If they mean a code or password: an earlier version saved some, which you are never shown, so NEVER say that none is saved. Call again with the query 'saved codes' for those."
                : ""),
          };
          break;
        }

        if (resolution.status === "ambiguous") {
          noteForgetTargets(ctx, ...resolution.candidates.map((c) => c.content));
          result = {
            needs_disambiguation: true,
            candidates: resolution.candidates.map((c) => c.content),
            message:
              "Several remembered facts match and NOTHING was deleted. List the candidate texts to the user VERBATIM and ask which one to forget. When they answer in their NEXT message, call forget_memory again with that candidate's exact text as the query.",
          };
          break;
        }

        const group = resolution.group;
        // Whether this call previews or commits, the fact is on its way out —
        // never let this turn's transcript teach it back.
        noteForgetTargets(ctx, group.content);

        const conversationId = ctx.conversationId;
        const turnId = ctx.turnId;
        // Without conversation continuity the confirmation cannot happen, so
        // refuse rather than delete. A memory removed by mistake is not
        // recoverable, and a caller with no conversation (a one-shot API
        // request, say) has nobody to ask.
        if (!conversationId || !turnId) {
          result = {
            error:
              "This request isn't part of an ongoing conversation, so the user cannot be asked to confirm — and memories are only ever deleted after they confirm. NOTHING was deleted.",
          };
          break;
        }

        // "No, only the alarm code" makes the model call again as well, so for the codes a later
        // call is not enough: it has to be the one for all of them.
        const forAll = codes.length === 0 || normalizeFactContent(query) === ALL_CODES;
        if (!forAll || !isConfirmed(conversationId, ctx.userId, group.normalized, { ...ctx, turnId })) {
          // An open question stays open, so that a yes the model has just heard counts in this turn.
          const asked = !forAll && pendingIdentities(conversationId, ctx.userId).includes(group.normalized);
          if (!asked) recordPreview(conversationId, ctx.userId, group.normalized, { ...ctx, turnId });
          result = {
            confirmation_required: true,
            memory_to_forget: group.content,
            message: codes.length > 0
              ? "This is a PREVIEW — NOTHING has been forgotten yet (this is expected, not an error). An earlier version saved these. You are NEVER shown their text or what they are for, so do NOT guess, and do NOT claim that the one the user means is among them. " +
                (asked
                  ? `You have asked about them before. ONLY if the message you are answering agrees to forget them ALL, call forget_memory now with the query "${ALL_CODES}". Otherwise: `
                  : "") +
                `Tell the user how many saved codes or passwords there are, that you do not use them or read them out, that they can only be forgotten all together, and that a few may be other memories with a number in them, which the user can tell you again. Ask whether to forget them ALL. Then STOP. Only after they agree to that in their NEXT message, call forget_memory with the query "${ALL_CODES}". If they say no, or want only one of them gone, do NOT call it again: everything stays as it is. Never tell the user they are forgotten until a call returns "success": true.`
              : 'This is a PREVIEW — NOTHING has been forgotten yet (this is expected, not an error, so do NOT retry or reword in this turn). Tell the user you will forget exactly this memory, quoting "memory_to_forget" word for word, and ask them to confirm. Then STOP. After they say yes in their NEXT message, call forget_memory again with "query" set to that exact text to actually forget it. Never tell the user a memory is forgotten until a call returns "success": true.',
          };
          break;
        }

        let failures = 0;
        for (const id of group.ids) {
          const deleted = await ctx.memory.deleteFact(ctx.userId, id);
          if (!deleted) failures++;
        }
        if (failures > 0) {
          // Re-arm with the CURRENT turnId so "try again" next turn commits
          // straight away instead of restarting the confirmation.
          rearm(conversationId, ctx.userId, group.normalized, turnId);
          result = {
            error:
              "The memory service could not delete that right now. Tell the user it didn't work and to ask again in a moment. They may have to confirm once more.",
          };
          break;
        }
        result = {
          success: true,
          forgotten: group.content,
          summary: `Forgotten: "${group.content}". This memory is gone for good.`,
        };
        break;
      }

      default:
        result = { error: `Unknown tool: ${toolName}` };
    }

    const elapsed = Date.now() - start;
    console.log(`[tool] ${toolName} completed in ${elapsed}ms`);
    return result;
  } catch (error) {
    const elapsed = Date.now() - start;
    const message = error instanceof Error ? error.message : String(error);
    console.log(`[tool] ${toolName} failed in ${elapsed}ms: ${describeToolFailure(toolName, input, error)}`);
    return { error: message };
  }
}

/**
 * Filter out garbage facts that the LLM extracted despite prompt instructions.
 * Delegates to shared pattern matching in fact-patterns.ts.
 */
export function filterExtractedFacts(facts: ExtractedFact[]): { kept: ExtractedFact[]; skipped: { fact: ExtractedFact; reason: string }[] } {
  return filterFacts(facts);
}

export async function extractAndStoreFacts(
  memory: IMemoryStore,
  extractor: IFactExtractor,
  userId: string,
  userMessage: string,
  assistantResponse: string,
  /**
   * Memories this turn's forget_memory calls touched (see ToolContext). Any
   * extracted fact that merely restates one of them is dropped — otherwise
   * "forget that my name is Jure" teaches it straight back under a new id and
   * the user watches a deleted memory reappear. Anything else in the same turn
   * ("…and my name is now Alex") is stored as usual.
   */
  forgetTargets?: string[]
): Promise<number> {
  // The model reads these too, so no code or password from an earlier version.
  const existingFacts = (await memory.getFacts(userId)).filter((fact) => !givesSecret(fact.content));

  const extractedFacts = await extractor.extract(
    userMessage,
    assistantResponse,
    existingFacts
  );

  // Filter out garbage
  const { kept, skipped } = filterExtractedFacts(extractedFacts);

  for (const { reason } of skipped) {
    console.debug(`[filter] Skipped a fact for ${userId}: ${reason}`);
  }

  const targets = forgetTargets ?? [];
  const survivors =
    targets.length === 0
      ? kept
      : kept.filter((fact) => {
          if (targets.some((target) => looksLikeRelearn(fact.content, target))) {
            console.log(`[memory] extraction dropped a fact for ${userId}: it re-learns a memory just forgotten`);
            return false;
          }
          return true;
        });

  if (survivors.length === 0) return 0;

  // Delete replaced facts first
  for (const fact of survivors) {
    if (fact.replaces && fact.replaces.length > 0) {
      for (const oldFactId of fact.replaces) {
        const deleted = await memory.deleteFact(userId, oldFactId);
        if (deleted) {
          console.log(`Replaced old fact ${oldFactId} for ${userId}`);
        }
      }
    }
  }

  // Batch store all surviving facts
  const ids = await memory.addFacts(
    userId,
    survivors.map((f) => ({ content: f.content, category: f.category, confidence: f.confidence }))
  );

  console.log(`[memory] Stored ${ids.length} new facts for ${userId}`);

  return ids.length;
}
