/**
 * What may be said about a failed request to the AI provider.
 *
 * The SDKs' error objects hold the provider's whole answer and its headers, and
 * a provider may quote the request back, or a part of the key. The log gets what
 * is needed to find the cause; whoever asked gets the kind of error only.
 */

import {
  AnthropicError,
  APIError as AnthropicAPIError,
  APIConnectionError as AnthropicConnectionError,
} from "@anthropic-ai/sdk/error";
import {
  OpenAIError,
  APIError as OpenAIAPIError,
  APIConnectionError as OpenAIConnectionError,
} from "openai/error";

const MAX_MESSAGE_LENGTH = 300;

type ProviderError = AnthropicAPIError | OpenAIAPIError;

const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof AnthropicAPIError || error instanceof OpenAIAPIError;

const isConnectionError = (error: unknown): boolean =>
  error instanceof AnthropicConnectionError || error instanceof OpenAIConnectionError;

const NOT_JSON = "an answer that is not valid JSON";
const BAD_KEY = "the API key contains a character that can't be sent, such as a line break";

/**
 * Failures without an answer from the provider whose message quotes what it is
 * about: JSON.parse the text it could not read, fetch the header with the key.
 * The SDKs pass both on, sometimes wrapped in an error of their own.
 */
function quotingFailure(error: unknown): string | undefined {
  if (!(error instanceof Error) || isProviderError(error)) return undefined;
  if (error instanceof SyntaxError || error.cause instanceof SyntaxError) return NOT_JSON;
  const fromRequest = error instanceof TypeError || isSdkError(error);
  return fromRequest && /header value|ByteString/i.test(error.message) ? BAD_KEY : undefined;
}

const isSdkError = (error: unknown): error is Error =>
  error instanceof AnthropicError || error instanceof OpenAIError;

/** For every SDK client: their own logger prints an answer they cannot read, whole. Failures reach us as errors anyway. */
export const SDK_LOG_LEVEL = "off";

/** For the log: one line for a provider's error, any other error as it is. */
export function loggableError(error: unknown): unknown {
  const failure = quotingFailure(error);
  if (failure) return failure;
  if (!isProviderError(error)) return isSdkError(error) ? clean(error.message) : error;
  const id = requestIdOf(error);
  return `${kindOf(error, isPlainName) || error.constructor.name}: ${clean(reasonOf(error))}${id ? ` (request ${id})` : ""}`;
}

/** An error in the middle of a stream has no status of its own; some providers put it in the error itself. */
export function providerStatus(error: unknown): number | undefined {
  const own = (error as { status?: unknown } | null | undefined)?.status;
  if (typeof own === "number" || !isProviderError(error)) return own as number | undefined;
  const body = error.error as Body | undefined;
  const code = "code" in error ? (error.code as unknown) : undefined;
  return [code, body?.status, body?.code, body?.error?.status, body?.error?.code]
    .map(Number)
    .find((status) => Number.isInteger(status) && status >= 400 && status < 600);
}

/** What to look at first, from the status alone: the provider's own words stay in the log. */
const HINTS: Record<number, string> = {
  401: "Check the API key.",
  403: "Check the API key and its limits.",
  404: "Check the model name.",
  429: "It is busy or a limit is reached, so try again in a moment.",
};

/** Kinds of error the caller may be told by name. Any other name stays in the log: a provider can put anything there. */
const KNOWN_KINDS = new Set([
  "api_error",
  "authentication_error",
  "billing_error",
  "context_length_exceeded",
  "insufficient_quota",
  "invalid_api_key",
  "invalid_request_error",
  "model_not_found",
  "not_found_error",
  "overloaded_error",
  "permission_error",
  "rate_limit_error",
  "rate_limit_exceeded",
  "request_too_large",
  "server_error",
  "timeout_error",
]);

/** For the caller, who may show it or read it out loud. Our own messages pass unchanged. */
export function publicErrorMessage(error: unknown): string {
  const failure = quotingFailure(error);
  if (failure === NOT_JSON) return "Received an answer that is not valid JSON.";
  if (failure) return `The request could not be sent: ${failure}. Enter it again.`;
  if (isConnectionError(error)) return "The AI provider could not be reached. The server log has the details.";
  if (isProviderError(error)) {
    const hint = HINTS[providerStatus(error) ?? 0];
    const kind = kindOf(error, (name) => KNOWN_KINDS.has(name));
    return `The AI provider returned an error${kind ? ` (${kind})` : ""}. ${hint ? `${hint} ` : ""}The server log has the details.`;
  }
  if (isSdkError(error)) return "The request to the AI provider failed. The server log has the details.";
  return error instanceof Error ? error.message : "Unknown error";
}

const isPlainName = (name: string): boolean => /^[a-z][\w.-]{1,60}$/i.test(name) && clean(name) === name;

/** "HTTP 401 authentication_error": the status and the provider's own names for it, those that `allowed` lets through. */
function kindOf(error: ProviderError, allowed: (name: string) => boolean): string {
  const code = "code" in error ? error.code : undefined;
  const names = [error.type, code].filter(
    (name, i, all) => typeof name === "string" && allowed(name) && all.indexOf(name) === i
  );
  const status = providerStatus(error);
  return [...(status ? [`HTTP ${status}`] : []), ...names].join(" ");
}

/** Only what looks like an id: it comes from a header the provider fills in. */
function requestIdOf(error: ProviderError): string | undefined {
  const id = error.requestID;
  return id && /^[\w-]{1,80}$/.test(id) && !KEY_PREFIX.test(id) ? id : undefined;
}

function reasonOf(error: ProviderError): string {
  const body = error.error as Body | undefined;
  if (body === undefined) return [plainMessage(error), deepestCause(error)].filter(Boolean).join(" ");
  // Never the SDK's own message here: without a reason it knows, it holds the whole answer.
  const own = reasonIn(body) ?? "no message";
  // A gateway's own message can be empty of meaning; the cause is in what it passes on.
  const passedOn = passedOnReason(body?.metadata?.raw);
  return passedOn ? `${own} ${passedOn}` : own;
}

/** An answer that is no JSON object, in the SDK's words: without the details Anthropic's SDK adds. */
const plainMessage = (error: ProviderError): string => error.message.replace(/ \(request_id: .*$/s, "");

interface Body {
  status?: unknown;
  code?: unknown;
  message?: unknown;
  detail?: unknown;
  error?: { message?: unknown; status?: unknown; code?: unknown };
  metadata?: { raw?: unknown };
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

/** The reason, from the places providers put it. */
function reasonIn(answer: Body | Body[] | null): string | undefined {
  // Gemini puts its error in a list.
  const body = Array.isArray(answer) ? answer[0] : answer;
  const detail = Array.isArray(body?.detail) ? (body.detail[0] as { msg?: unknown } | null)?.msg : body?.detail;
  return text(body) ?? text(body?.error?.message) ?? text(body?.message) ?? text(body?.error) ?? text(detail);
}

function passedOnReason(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    return reasonIn(JSON.parse(raw) as Body | null);
  } catch {
    return undefined;
  }
}

/** "connect ECONNREFUSED 127.0.0.1:11434" sits under "Connection error." and "fetch failed". */
function deepestCause(error: Error): string | undefined {
  let cause: unknown = error.cause;
  while (cause instanceof Error && cause.cause instanceof Error) cause = cause.cause;
  if (cause instanceof SyntaxError) return NOT_JSON;
  return cause instanceof Error ? cause.message : undefined;
}

const KEY_PREFIX = /(?:^|[-_])(?:sk|gsk|pk|hf|xai|pplx)[-_]|AIza/;

/** A provider's words without data, keys and quoted sentences, on one line. As good as it gets for free text. */
function clean(message: string): string {
  const line = message
    .slice(0, 1000)
    .replace(/\s+/g, " ")
    // From where data starts, as in `failed: {"input": …`, but not at `messages[0]`.
    .replace(/(?:\{|\[(?=\s*[{["'])).*$/, "(data)")
    .replace(/\b(?:(?:sk|gsk|pk|hf|xai|pplx)[-_]|Bearer )[\w*.-]+|\b[A-Za-z0-9]{24,}\b|\bAIza[\w-]+/g, "(key)")
    // A quoted name ("max_tokens") says what is wrong; a quoted sentence is someone's words.
    .replace(/(^|[\s(:[=,{])(["'`])((?:(?!\2(?!\w)).)*\s(?:(?!\2(?!\w)).)*)(?:\2(?!\w)|$)/g, "$1(quoted text)")
    .trim();
  return line.length > MAX_MESSAGE_LENGTH ? `${line.slice(0, MAX_MESSAGE_LENGTH)}…` : line;
}
