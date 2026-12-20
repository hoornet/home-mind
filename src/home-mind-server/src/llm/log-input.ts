/**
 * Tool arguments as the log may show them. Which tool was called with what is
 * the first thing a bug report needs, but the log is also pasted into bug
 * reports: no codes for locks and alarms, and nothing the user wants forgotten.
 */

/** `code`, `user_code`, `usercode`, `alarm_code`, `pin`, `door_pin`, `password`, but not `shopping`. */
const SECRET_FIELD = /code(?!c)|passw|(^|[^a-z])pin([^a-z]|$)/i;
const HIDDEN = "(not logged)";

export function describeToolInput(toolName: string, input: unknown): string {
  return toolName === "forget_memory" ? HIDDEN : JSON.stringify(input, hideSecrets);
}

function hideSecrets(key: string, value: unknown): unknown {
  if (SECRET_FIELD.test(key)) return HIDDEN;
  if (typeof value !== "string" || !/code|pin|passw/i.test(value)) return value;
  // Some models send an object as JSON text.
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" ? parsed : value;
  } catch {
    return /^\s*[[{]/.test(value) ? HIDDEN : value;
  }
}

/** Why a tool call failed. Home Assistant may repeat a refused code, so a call with something to hide logs its status only. */
export function describeToolFailure(toolName: string, input: unknown, error: unknown): string {
  if (error instanceof SyntaxError) return "Home Assistant's answer is not valid JSON";
  const message = error instanceof Error ? error.message : String(error);
  const refused = /^HA API error \d+/.exec(message);
  return refused && describeToolInput(toolName, input).includes(HIDDEN) ? refused[0] : message;
}

/** One tool call as the model sent it, or the part of it in one chunk: everything but the arguments. */
export function describeToolCall(call: {
  id?: string;
  index?: number;
  function?: { name?: string; arguments?: string };
}): string {
  const known = new Set(["id", "index", "type", "function"]);
  const extra = Object.keys(call).filter((field) => !known.has(field));
  return (
    `${call.function?.name || "(no name)"} index=${call.index ?? "none"} id=${call.id ?? "none"} ` +
    `arguments=${call.function?.arguments?.length ?? 0} characters${extra.length > 0 ? ` with ${extra.join(", ")}` : ""}`
  );
}
