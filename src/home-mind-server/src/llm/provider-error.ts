/**
 * What may be said about a failed request to the AI provider.
 *
 * The SDKs' error objects hold the provider's whole answer and its headers, and
 * a provider may quote the request back, or a part of the key. The log gets what
 * is needed to find the cause; whoever asked gets the kind of error only.
 */

import { APIError as AnthropicAPIError, APIConnectionError as AnthropicConnectionError } from "@anthropic-ai/sdk/error";
import { APIError as OpenAIAPIError, APIConnectionError as OpenAIConnectionError } from "openai/error";

const MAX_MESSAGE_LENGTH = 300;

type ProviderError = AnthropicAPIError | OpenAIAPIError;

const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof AnthropicAPIError || error instanceof OpenAIAPIError;

const isConnectionError = (error: unknown): boolean =>
  error instanceof AnthropicConnectionError || error instanceof OpenAIConnectionError;

/** For the log: one line for a provider's error, any other error as it is. */
export function loggableError(error: unknown): unknown {
  // The message of a JSON.parse error quotes the text it could not read.
  if (error instanceof SyntaxError) return "an answer that is not valid JSON";
  if (!isProviderError(error)) return error;
  const id = error.requestID ? ` (request ${error.requestID})` : "";
  return `${kindOf(error)}: ${clean(reasonOf(error))}${id}`;
}

/** What to look at first, from the status alone: the provider's own words stay in the log. */
const HINTS: Record<number, string> = {
  401: "Check the API key.",
  403: "Check the API key and its limits.",
  404: "Check the model name.",
  429: "It is busy or a limit is reached, so try again in a moment.",
};

/** For the caller, who may show it or read it out loud. Our own messages pass unchanged. */
export function publicErrorMessage(error: unknown): string {
  if (error instanceof SyntaxError) return "Received an answer that is not valid JSON.";
  if (isConnectionError(error)) return "The AI provider could not be reached. The server log has the details.";
  if (isProviderError(error)) {
    const hint = HINTS[error.status ?? 0];
    return `The AI provider returned an error (${kindOf(error)}). ${hint ? `${hint} ` : ""}The server log has the details.`;
  }
  return error instanceof Error ? error.message : "Unknown error";
}

/** "HTTP 401 authentication_error": the status and the provider's own names for it, if they look like names. */
function kindOf(error: ProviderError): string {
  const code = "code" in error ? error.code : undefined;
  const names = [error.type, code].filter(
    (name, i, all) => typeof name === "string" && /^[a-z][\w.-]{1,60}$/i.test(name) && all.indexOf(name) === i
  );
  // An error in the middle of a stream has no status of its own; some providers put it in `code`.
  const status = error.status ?? (typeof code === "number" ? code : undefined);
  return [status ? `HTTP ${status}` : error.constructor.name, ...names].join(" ");
}

function reasonOf(error: ProviderError): string {
  const body = error.error as Body | undefined;
  if (body === undefined) return [error.message, deepestCause(error)].filter(Boolean).join(" ");
  const own = text(body?.error?.message) ?? text(body?.message) ?? "no message";
  // A gateway's own message can be empty of meaning; the cause is in what it passes on.
  const passedOn = passedOnMessage(body?.metadata?.raw);
  return passedOn ? `${own} ${passedOn}` : own;
}

interface Body {
  message?: unknown;
  error?: { message?: unknown };
  metadata?: { raw?: unknown };
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

function passedOnMessage(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const answer = JSON.parse(raw) as Body | null;
    return text(answer?.error?.message) ?? text(answer?.message);
  } catch {
    return undefined;
  }
}

/** "connect ECONNREFUSED 127.0.0.1:11434" sits under "Connection error." and "fetch failed". */
function deepestCause(error: Error): string | undefined {
  let cause: unknown = error.cause;
  while (cause instanceof Error && cause.cause instanceof Error) cause = cause.cause;
  return cause instanceof Error ? cause.message : undefined;
}

/** A provider's words without keys and without quoted sentences, on one line. */
function clean(message: string): string {
  const line = message
    .slice(0, 1000)
    .replace(/\s+/g, " ")
    .replace(/\b(?:sk-|Bearer )[\w*.-]+|\b(?=\w*\d)[A-Za-z0-9]{24,}\b|\bAIza[\w-]+/g, "(key)")
    // A quoted name ("max_tokens") says what is wrong; a quoted sentence is someone's words.
    .replace(/(^|[\s(:[])(["'`])((?:(?!\2).)*\s(?:(?!\2).)*)(?:\2(?!\w)|$)/g, "$1(quoted text)")
    .trim();
  return line.length > MAX_MESSAGE_LENGTH ? `${line.slice(0, MAX_MESSAGE_LENGTH)}…` : line;
}
