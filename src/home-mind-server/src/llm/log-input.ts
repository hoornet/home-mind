/**
 * Tool arguments as the log may show them. Which tool was called with what is
 * the first thing a bug report needs, but the log is also pasted into bug
 * reports: no codes for locks and alarms, and nothing the user wants forgotten.
 */

const SECRET_FIELDS = /^(code|pin|password|passcode)$/i;
const HIDDEN = "(not logged)";

export function describeToolInput(toolName: string, input: unknown): string {
  return toolName === "forget_memory" ? HIDDEN : JSON.stringify(input, hideSecrets);
}

function hideSecrets(key: string, value: unknown): unknown {
  if (SECRET_FIELDS.test(key)) return HIDDEN;
  if (typeof value !== "string" || !/code|pin|password/i.test(value)) return value;
  // Some models send an object as JSON text.
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" ? parsed : value;
  } catch {
    return /^\s*[[{]/.test(value) ? HIDDEN : value;
  }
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
