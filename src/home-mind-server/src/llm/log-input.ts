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
/**
 * Slovenian names by their English ones: `koda_vrata`, "geslo", "šifra", "pri kodi", but not Škoda or Kodi.
 * The most common German, French, Spanish and Italian ones too: "Türcode", "mot de passe", "código".
 */
const english = (text: string): string =>
  text
    .normalize("NFC")
    .replace(/(?<![sš])kod(a|e|o|ah|am|ama|ami)?(?!\p{L})/giu, "code")
    .replace(/(?<!\p{L}|media_player\.)kodi(?!\.?\p{L})/gu, "code")
    .replace(/(gesl(o|a|u|i|om|oma|ih|em)|gesel|[sš]ifr(a|e|o|i|ah|am|ama|ami)|[sš]ifer)(?!\p{L})/giu, "password")
    .replace(/(?<!\p{L})pin(a|e|u|i|om|oma|ov|ih)(?!\p{L})/giu, "pin")
    .replace(/\p{L}{0,20}(alarm|t[uü]r|tor|garagen?|schloss|zugangs|sicherheits)code/giu, "alarm code")
    .replace(/(?<!\p{L})(c[oó]digo|codice)(?!\p{L})/giu, "code")
    .replace(/kennwort|passwort|mot de passe|contrase[nñ]a/giu, "password")
    .replace(/(?<!\p{L})((haus|garagen)?t[uü]r|porte|puerta|porta|portail|cancello|garagentor|serrure|cerradura)(?!\p{L})/giu, "door")
    .replace(/(?<!\p{L})f[uü]r(?!\p{L})/giu, "for")
    .replace(/(?<!\p{L})schl[uü]ssel(?!\p{L})/giu, "key")
    .replace(/(?<=\s)(ist|lautet|est|es|è)(?=\s)/giu, "is");
const matches = (pattern: RegExp, text: string): boolean =>
  [text, words(text)].some((form) => pattern.test(form) || pattern.test(english(form)));

/** After the name of a code: what gives it, "is 4711", "je hruska", "= x". */
const GIVEN = /(code|passw\w*|passcode|passphrase|pin)[^\w;]+(\w+[^\w;]+){0,3}?(is|are|was|je|so|bo)\s+\S/i;
/** What a code opens. Error, postal, area and QR codes open nothing, and are worth remembering. */
const GUARD = String.raw`(?<![a-z])(alarm|door|lock|gate|garage|safe|keypad|entry|access|security|wi-?fi|wlan|network|unlock|disarm|vrat|klju[cč]avnic|gara[zž]|sef|vhod|dostop|varnost|omre[zž]j)\w*`;
const CODE_WORD = String.raw`(code|(?<![a-z])pin(?![a-z]))`;
/** A code or PIN within a few words of what it opens: "front door code", "koda za vrata". */
const GUARDED_CODE = new RegExp(
  `${GUARD}\\W+(\\w+\\W+){0,3}?${CODE_WORD}|${CODE_WORD}\\W+(\\w+\\W+){0,3}?${GUARD}`,
  "i"
);
const PASSWORD = /passw|passcode|passphrase/i;
/** A PIN given outright, whatever it opens: "PIN: 1234", "the PIN for my phone is 1234", but not "the relay pin is 12". */
const PIN_GIVEN = /(?<![a-z])pin(\s*[:=]\s*\d{3}|\W+(\w+\W+){0,3}?(is|are|was|je)\s+\d{3})/i;
/**
 * Codes and words that open nothing: an error code, a QR or postal code, a
 * password manager. Taken out before the check, so "the garage door error code
 * is E4" and "koda napake alarma je 100" are remembered.
 */
const OPENS_NOTHING =
  /\b(error|fault|status|qr|bar|postal|post|zip|area|country|dress|colou?r|product|model|serial|region|battery)[\s-]+code\b|\bcode[\s-]+(napak\w*|postale?|(d'|de |di )?err\w+)|\bpassw\w*[\s-]+(manager|vault|app|policy|reset)\b/gi;

/**
 * A value right after the name of a code: "code 4711", "PIN: 1234", "geslo = x", but not
 * "the door code every 180 days". Only a colon between digits can be a time, "22:30":
 * "password:12monkeys" gives a password.
 */
const NAMED_VALUE = /(code|pin|passw\w*|passcode|passphrase)\W{1,3}(\d[ -]?){3}|(?<!\d)[:=]|[:=](?!\d\d(?!\d))/i;
/** A code of any kind given as digits: "the code for the shed is 1234". Error and postal codes are taken out first. */
const CODE_DIGITS = /(?<![a-z])code\W+(\w+\W+){0,4}?(is|are|was|je|:|=)\s*(\d[ -]?){3}/i;
/** Something being opened or switched off. */
const OPENING = /\b(open\w*|unlock\w*|disarm\w*|arm(s|ed|ing)?|odpr\w*|odklen\w*)\b/i;
/** The value first: "uses blue-elephant as the Wi-Fi password", "set 4711 as the alarm code". */
const VALUE_FIRST = /\bas\s+(the\s+|a\s+|an\s+|my\s+|our\s+)?([\w-]+\s+){0,2}?(password|passcode|passphrase|pin|code)\b(?!\s+(?!(for|to|at|in|on)\b)[a-z])/i;
/**
 * Digits to key in, with no word for a code: "to open the gate you punch in 2580".
 * Only next to something being opened, so "types 120 words per minute" is kept.
 */
const KEYED_DIGITS = /\b(punch|enter|type|key|dial|tap)(s|es|ed|ing)?\s+(in\s+)?(\w+\s+){0,2}?(\d[ -]?){3}/i;

/** Where a value ends. "is 2000 mm" and "with 1000 lux" are measurements, not codes. */
const END = String.raw`["')]*\s*([.,;!?]|$|(and|or|but|for|to|in|at|on|when|if|za|in|ali|ko)\b)`;
/** Four to eight digits, however they are grouped: "4711", "47 11", "12-34-56". */
const DIGITS = String.raw`["'(]*\d([ -]?\d){3,7}(?!\d)${END}`;
/** One word of eight characters or more with a digit in it, as Wi-Fi keys are. */
const KEY_VALUE = String.raw`["'(]*(?=\S*\d)[\w!@#$%&*+-]{8,}${END}`;
/** The same without an end, for a value that comes first. */
const FIRST_DIGITS = String.raw`(?<![\w.,:-])\d([ -]?\d){3,7}`;
/** Other ways of giving a value, most of them without the word code, PIN or password. */
const UNNAMED = [
  // "Set the alarm code to 4711", "changed the Wi-Fi password to hunter2"
  String.raw`(code|(?<![a-z])pin(?![a-z]))\s+(\w+\s+){0,3}?(to|na)\s+${DIGITS}`,
  String.raw`passw\w*\s+(to|na)\s+(?=\S*\d)\S{4,}`,
  // "4711 is the front door code", "4711 opens the front door", "use 4711 to open the gate"
  String.raw`${FIRST_DIGITS}\s+(is|je)\s+(\w+\s+){0,3}?(code|pin|passw\w*)(?![a-z])`,
  String.raw`${FIRST_DIGITS}\s+(opens|unlocks|disarms|odpre|odklene)(?![a-z])`,
  String.raw`\b(use|enter|type|press|key in|punch in|dial)(s|es|ed|ing)?\s+${FIRST_DIGITS}\s+to\s+(open|unlock|disarm)`,
  // "The alarm is 4711", "alarm je 4711", but not "the door sensor threshold is 1500"
  `${GUARD}\\s+((panel|keypad|system)\\s+)?(is|are|je|so)\\s+${DIGITS}`,
  // "The gate opens with 2580", "disarm it with 4711"
  String.raw`\b(open\w*|unlock\w*|disarm\w*|odpr\w*|odklen\w*|izklop\w*)\W+(\w+\W+){0,5}?(with|using|by|s|z)\s+${DIGITS}`,
  // "The keypad combination is 2580", "safe combination: 12-34-56"
  `${GUARD}\\W+(\\w+\\W+){0,2}?(combination|kombinacij\\w*)\\W+(\\w+\\W+){0,3}?${DIGITS}`,
  // "The guest network key is hunter2x", "Wi-Fi key: 12345678"
  String.raw`(?<![a-z])(wi-?fi|wlan|network|omre[zž]j\w*)\W+(\w+\W+)?(key|klju[cč])(\s+(is|je)\s+|\s*[:=]\s*)${KEY_VALUE}`,
  // "Our Wi-Fi is blue-elephant-22"
  String.raw`(?<![a-z])(wi-?fi|wlan)\s+(is|je)\s+${KEY_VALUE}`,
].map((pattern) => new RegExp(pattern, "i"));

/**
 * A sentence that gives a code, PIN or password: "the alarm code is 4711",
 * "Wifi geslo je hruska", "PIN: 1234". One that only mentions one ("the gate has a
 * keypad code"), and codes that open nothing ("error code E4 is normal"), do not.
 * Narrower than what the log hides: this decides what is never remembered, and
 * which memories from before that are kept from the model.
 */
export function givesSecret(text: string): boolean {
  return [text, words(text)].some((form) =>
    [form, english(form)].some((whole) => {
      const f = whole.replace(OPENS_NOTHING, " ");
      return (
        CODE_DIGITS.test(f) ||
        // Not when the digits belong to a code that opens nothing: "the postal code for the garage is 1000".
        (f === whole && UNNAMED.some((pattern) => pattern.test(f))) ||
        (KEYED_DIGITS.test(f) && (OPENING.test(f) || new RegExp(GUARD, "i").test(f))) ||
        (VALUE_FIRST.test(f) && (PASSWORD.test(f) || GUARDED_CODE.test(f))) ||
        ((PASSWORD.test(f) || GUARDED_CODE.test(f) || PIN_GIVEN.test(f)) &&
          (NAMED_VALUE.test(f) || GIVEN.test(f)))
      );
    })
  );
}

/** Whether a request is about a code, PIN or password, whichever it is: "alarm code", "koda za alarm", but not "postal code". */
export function namesCode(text: string): boolean {
  return [text, english(text)].some((form) =>
    /(?<![a-z])(codes?|pins?)(?![a-z])|passw|passcode|passphrase/i.test(form.replace(OPENS_NOTHING, " "))
  );
}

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
