import { inspect } from "node:util";
import { vi } from "vitest";

/** Catch everything a test writes to the console, by whichever method; call the result to read it. */
export function captureConsole(): () => string {
  const spies = (["log", "info", "debug", "warn", "error"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {})
  );
  // As console prints it: an object is written out, not "[object Object]".
  return () => spies.flatMap((spy) => spy.mock.calls.map((args) => args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 8 }))).join(" "))).join("\n");
}
