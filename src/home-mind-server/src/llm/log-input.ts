/**
 * Tool arguments as the log may show them. Which tool was called with what is
 * the first thing a bug report needs, but the log is also pasted into bug
 * reports: no codes for locks and alarms, and nothing the user wants forgotten.
 */

/** `code`, `user_code`, `usercode`, `alarm_code`, `pin`, `door_pin`, `userPin`, `password`, but not `shopping`. */
const SECRET_FIELD = /code(?!c)|passw|(^|[^a-z]|user|door|gate|garage|lock|alarm|access|entry)pin([^a-z]|$)/i;
/** What a code in an id or a search looks like: `pin=4711`, "code 4711". Any other text that names one is hidden whole. */
const VALUE = /(\d[ -]?){3}|[:=]/;
/** A text helper, whatever its name says (in any language), and a number named after a code. */
const SECRET_HELPER =
  /\b(input_)?text(\.[a-z0-9_]|\\*")|\b(input_)?number\.\w*(code(?!c)|passw|(?<![a-z])pin(?![a-z])|pin\d|(user|door|gate|garage|lock|alarm|access|entry)pin)/i;
const HIDDEN = "(not logged)";

/** `userPin` as `user_Pin` and `doorPINValue` as `door_PIN_Value`, so that the words can be told apart. */
const words = (text: string): string =>
  text.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2");
/** Slovenian names by their English ones: `koda_vrata`, "geslo", "šifra", "pri kodi", but not Škoda or Kodi. */
const english = (text: string): string =>
  text
    .normalize("NFC")
    .replace(/(?<![sš])kod(a|e|o|ah|am|ama|ami)?(?!\p{L})/giu, "code")
    .replace(/(?<!\p{L}|media_player\.)kodi(?!\.?\p{L})/gu, "code")
    .replace(/(gesl(o|a|u|i|om|oma|ih|em)|gesel|[sš]ifr(a|e|o|i|ah|am|ama|ami)|[sš]ifer)(?!\p{L})/giu, "password")
    .replace(/(?<!\p{L})pin(a|e|u|i|om|oma|ov|ih)(?!\p{L})/giu, "pin");
const matches = (pattern: RegExp, text: string): boolean =>
  [text, words(text)].some((form) => pattern.test(form) || pattern.test(english(form)));

export function describeToolInput(toolName: string, input: unknown): string {
  if (toolName === "forget_memory") return HIDDEN;
  const shown = JSON.stringify(input, (_key, value: unknown) => unpacked(value)) ?? "null";
  const written = matches(SECRET_HELPER, shown);
  return JSON.stringify(JSON.parse(shown), (key, value: unknown) => hideSecrets(key, value, written, toolName === "search_entities"));
}

/** Some models send an object as JSON text. */
function unpacked(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" ? parsed : value;
  } catch {
    return value;
  }
}

/** `written`: the call is about a helper. Its new content is the `value`, or in a scene what its id stands for. */
function hideSecrets(key: string, value: unknown, written: boolean, search: boolean): unknown {
  if (matches(SECRET_FIELD, key) || (written && (key === "value" || matches(SECRET_HELPER, key)))) return HIDDEN;
  if (typeof value !== "string") return value;
  const broken = /^\s*[[{]/.test(value) && /code|pin|passw|value|text/i.test(value);
  const helper = written && /\bvalue\b|(text|number)\.\w+["']?\s*:/i.test(value);
  const sentence = !search && /\s/.test(value);
  const named = (sentence || VALUE.test(value)) && matches(SECRET_FIELD, value);
  return broken || helper || named ? HIDDEN : value;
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
