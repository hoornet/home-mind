import { describe, it, expect } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { loggableError, publicErrorMessage } from "./provider-error.js";

const headers = new Headers({ "request-id": "req_1", "x-request-id": "req_1", "set-cookie": "session=cookie" });
const openai = (status: number | undefined, body: object) =>
  status ? OpenAI.APIError.generate(status, { error: body }, undefined, headers) : new OpenAI.APIError(undefined, body, undefined, headers);
const anthropic = (status: number, type: string, message: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, undefined, headers);

describe("provider errors", () => {
  it("leaves enough in the log to find the cause", () => {
    expect(loggableError(anthropic(401, "authentication_error", "invalid x-api-key"))).toBe(
      "HTTP 401 authentication_error: invalid x-api-key (request req_1)"
    );
    expect(loggableError(anthropic(400, "invalid_request_error", "prompt is too long: 9 tokens > 8 maximum"))).toContain(
      "prompt is too long: 9 tokens > 8 maximum"
    );
    expect(
      loggableError(
        openai(400, { message: "Unsupported parameter: 'max_tokens' is not supported.", type: "invalid_request_error", code: "unsupported_parameter" })
      )
    ).toBe("HTTP 400 invalid_request_error unsupported_parameter: Unsupported parameter: 'max_tokens' is not supported. (request req_1)");
    expect(loggableError(openai(400, { message: "nope/nope is not a valid model ID", code: 400 }))).toContain(
      "HTTP 400: nope/nope is not a valid model ID"
    );
  });

  it("reads the cause a gateway passes on, and nothing else of it", () => {
    const raw = JSON.stringify({ error: { message: "Invalid value: 'developer'.", input: "my dog Fido" } });
    const logged = loggableError(openai(400, { message: "Provider returned error", code: 400, metadata: { raw, flagged_input: "Fido" } }));
    expect(logged).toContain("Provider returned error Invalid value: 'developer'.");
    expect(logged).not.toContain("Fido");
  });

  it("keeps keys, quoted sentences and the rest of the answer out of the log", () => {
    const logged = [
      openai(401, { message: "Incorrect API key provided: sk-proj-****************WXYZ. See https://example.com", code: "invalid_api_key" }),
      openai(401, { message: "Bad token 1234567890abcdef1234567890ABCDEF" }),
      openai(400, { message: 'Blocked: "my dog is WXYZ", sorry' }),
      openai(400, { message: `Blocked: "my dog is WXYZ ${"and so on ".repeat(500)}"` }),
      openai(400, { prompt: "WXYZ" }),
    ].map(loggableError);
    expect(logged.join("\n")).not.toMatch(/WXYZ|1234567890|session=cookie/);
    expect(logged[0]).toContain("HTTP 401 invalid_api_key: Incorrect API key provided: (key)");
  });

  it("says why there was no connection", () => {
    const cause = new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:11434") });
    const error = new OpenAI.APIConnectionError({ message: "Connection error.", cause });
    expect(loggableError(error)).toBe("APIConnectionError: Connection error. connect ECONNREFUSED 127.0.0.1:11434");
    expect(publicErrorMessage(error)).toBe("The AI provider could not be reached. The server log has the details.");
  });

  it("names the error of a stream that broke off", () => {
    expect(loggableError(openai(undefined, { message: "Upstream idle", code: 502 }))).toContain("HTTP 502: Upstream idle");
  });

  it("gives the caller the kind of error only", () => {
    expect(publicErrorMessage(anthropic(404, "not_found_error", "model: WXYZ"))).toBe(
      "The AI provider returned an error (HTTP 404 not_found_error). Check the model name. The server log has the details."
    );
    expect(publicErrorMessage(openai(400, { message: "x", type: "WXYZ said this" }))).not.toContain("WXYZ");
  });

  it("passes our own errors on, but not the text of unreadable JSON", () => {
    const own = new Error("Shodh API error 503");
    expect(loggableError(own)).toBe(own);
    expect(publicErrorMessage(own)).toBe("Shodh API error 503");
    let broken: unknown;
    try {
      JSON.parse("Fido is the dog");
    } catch (error) {
      broken = error;
    }
    expect(String(broken)).toContain("Fido");
    expect(`${loggableError(broken)} ${publicErrorMessage(broken)}`).not.toContain("Fido");
  });
});
