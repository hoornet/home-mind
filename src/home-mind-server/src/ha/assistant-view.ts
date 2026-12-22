/**
 * What Home Assistant's answers may show the assistant.
 *
 * A state carries every attribute its integration sets, and some of them are
 * credentials, such as an `access_token` and addresses that carry one.
 * Coordinates say where people are. Neither is needed to answer anything the
 * assistant is for, and whatever the model sees it can repeat to whoever is
 * talking to it, signed in or not. So they are taken out of every state and
 * service answer before the model gets it.
 *
 * By name and by shape rather than by integration, so a new one that stores a
 * token the same way is covered too.
 */

/** Attribute names that hold a credential, when what they hold is text. */
const SECRET_KEY = /token|auth_?sig|api_?key|passw|secret/i;
/** An entity id used as a key, as in a service answer: `calendar.secretary` is a calendar, not a secret. */
const ENTITY_KEY = /^[a-z0-9_]+\.[a-z0-9_]+$/;
/** Where something or someone is. */
const LOCATION_KEY = /^(latitude|longitude|lat|lon|lng|gps_accuracy|altitude|gps|coordinates)$/i;
/** A place written as a value, "46.0512,14.5051", as travel-time sensors keep their origin. */
const COORDINATES = /^\s*[[(]?\s*-?\d{1,3}\.\d{2,}\s*,\s*-?\d{1,3}\.\d{2,}\s*[\])]?\s*$/;
/** Names under which a place may be kept as a list. A colour is a pair of numbers too, so the name decides. */
const PLACE_KEY = /locat|coord|gps|geo|position/i;
/** An address that carries its own credential: a login before the host, or a token, key, signature or password after it. */
const SECRET_VALUE =
  /:\/\/[^/\s@]+:[^/\s@]*@|[?&#;](token|access_token|auth|authsig|sig|signature|key|api_?key|apikey|pass|passwd|password|pwd|secret)=/i;

/** A latitude and longitude as a list, "Location: [46.0512, 14.5051]", as the phone app's address sensor keeps them. */
function isPlace(list: unknown[]): boolean {
  if (list.length !== 2 && list.length !== 3) return false;
  const numbers = list.map((n) => (typeof n === "string" && n.trim() !== "" ? Number(n) : n));
  return (
    numbers.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    numbers.slice(0, 2).every((n) => Math.abs(n as number) <= 180) &&
    numbers.some((n) => !Number.isInteger(n))
  );
}

/** A copy of `value` without credentials or coordinates, at any depth. */
export function forAssistant<T>(value: T): T {
  return strip(value, 0, "") as T;
}

/** @param name The attribute that holds `value`, also when it sits in a list there. */
function strip(value: unknown, depth: number, name: string): unknown {
  if (depth > 20) return undefined;
  if (typeof value === "string") return SECRET_VALUE.test(value) || COORDINATES.test(value) ? undefined : value;
  if (Array.isArray(value)) {
    if (PLACE_KEY.test(name) && isPlace(value)) return undefined;
    return value.map((item) => strip(item, depth + 1, name)).filter((item) => item !== undefined);
  }
  if (value === null || typeof value !== "object") return value;
  const kept: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (LOCATION_KEY.test(key)) continue;
    // Counts such as `total_tokens` and flags such as `password_required` stay.
    if (typeof item === "string" && SECRET_KEY.test(key) && !ENTITY_KEY.test(key)) continue;
    const shown = strip(item, depth + 1, key);
    if (shown !== undefined) kept[key] = shown;
  }
  return kept;
}
