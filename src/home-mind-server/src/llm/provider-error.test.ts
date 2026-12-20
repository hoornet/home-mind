import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, vi, afterEach } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { SDK_LOG_LEVEL, loggableError, providerStatus, publicErrorMessage } from "./provider-error.js";
import { captureConsole } from "../test-console.js";

const headers = new Headers({ "request-id": "req_1", "x-request-id": "req_1", "set-cookie": "session=cookie" });
const openai = (status: number | undefined, body: object) =>
  status ? OpenAI.APIError.generate(status, { error: body }, undefined, headers) : new OpenAI.APIError(undefined, body, undefined, headers);
const anthropic = (status: number, type: string, message: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, undefined, headers);

describe("the SDKs' own log", () => {
  it("is off in every client we make", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const clients = files.flatMap((f) => readFileSync(join(root, f), "utf8").match(/new (?:Anthropic|OpenAI)\([^)]*/g) ?? []);
    expect(clients.length).toBeGreaterThanOrEqual(4);
    for (const client of clients) expect(client).toContain("logLevel: SDK_LOG_LEVEL");
  });
});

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
      openai(400, { message: `Incorrect token gsk_1234567890 input="my dog WXYZ" and 'don't unlock WXYZ'` }),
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
    const unread = new OpenAI.APIConnectionError({ cause: new SyntaxError('"WXYZ" is not valid JSON') });
    expect(loggableError(unread)).toBe("APIConnectionError: Connection error. an answer that is not valid JSON");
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

  it("takes names and ids only if they look like it", () => {
    const body = { message: "Bad key", type: "sk-WXYZ", code: "sk-proj-WXYZ" };
    for (const id of ["my dog WXYZ", "sk-WXYZ", "W".repeat(2500)]) {
      const error = OpenAI.APIError.generate(401, { error: body }, undefined, new Headers({ "x-request-id": id }));
      expect(loggableError(error)).toBe("HTTP 401: Bad key");
      expect(publicErrorMessage(error)).toBe(
        "The AI provider returned an error (HTTP 401). Check the API key. The server log has the details."
      );
    }
  });

  it("reads the status of an error in the middle of a stream the same way everywhere", () => {
    const error = openai(undefined, { message: "Slow down", code: 429 });
    expect(providerStatus(error)).toBe(429);
    expect(publicErrorMessage(error)).toContain("HTTP 429). It is busy");
    for (const body of [{ code: "402" }, { status: 402 }, { error: { code: 402 } }]) {
      expect(providerStatus(openai(undefined, body))).toBe(402);
    }
    expect(providerStatus(openai(undefined, { code: 422.2 }))).toBeUndefined();
  });

  describe("with the real clients", () => {
    const answer = (body: string) => async () => new Response(body, { headers: { "content-type": "text/event-stream" } });
    const ask = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };
    const failure = (request: () => Promise<unknown>) => request().then(() => undefined, (error: unknown) => error);
    afterEach(() => vi.restoreAllMocks());

    it("does not repeat a key that can't be sent", async () => {
      const apiKey = "sk-first\nWXYZ";
      for (const request of [
        () => new Anthropic({ apiKey, fetch: answer("") }).messages.create({ ...ask, max_tokens: 5 }),
        () => new OpenAI({ apiKey, fetch: answer("") }).chat.completions.create(ask),
      ]) {
        const error = await failure(request);
        expect(String(error)).toContain("WXYZ");
        expect(loggableError(error)).toContain("the API key contains a character that can't be sent");
        expect(`${loggableError(error)} ${publicErrorMessage(error)}`).not.toContain("WXYZ");
      }
    });

    const refused = (body: unknown, id = "req_1") => async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status: 400,
        headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", "request-id": id, "x-request-id": id },
      });
    const bothLog = async (body: unknown, id?: string) => {
      const fetch = refused(body, id);
      return [
        loggableError(await failure(() => new Anthropic({ apiKey: "k", fetch }).messages.create({ ...ask, max_tokens: 5 }))),
        loggableError(await failure(() => new OpenAI({ apiKey: "k", fetch }).chat.completions.create(ask))),
      ];
    };

    it("logs the reason wherever the provider put it", async () => {
      for (const body of [
        { error: "model llama is missing" },
        { detail: "model llama is missing" },
        { detail: [{ msg: "model llama is missing", input: "WXYZ" }] },
        { message: "model llama is missing" },
        [{ error: { message: "model llama is missing" } }],
      ]) {
        const line = "HTTP 400: model llama is missing (request req_1)";
        expect(await bothLog(body)).toEqual([line, line]);
      }
      expect((await bothLog({ message: "messages[0].content is empty" }))[0]).toContain("messages[0].content is empty");
      expect((await bothLog({ error: "invalid_request", message: "model llama is missing" }))[0]).toContain("is missing");
      const raw = JSON.stringify({ detail: "model llama is missing" });
      expect(loggableError(openai(400, { message: "Provider returned error", metadata: { raw } }))).toContain("is missing");
    });

    it("never logs an answer it does not understand, nor an id that is none", async () => {
      for (const body of [
        { prompt: "WXYZ" },
        { error: { code: "invalid_request", metadata: { flagged_input: "WXYZ", code: 4729 } } },
        { detail: [{ input: { code: "WXYZ" } }] },
        [{ input: "WXYZ" }],
      ]) {
        const lines = (await bothLog(body, "my dog WXYZ")).join("\n");
        expect(lines).toContain("no message");
        expect(lines).not.toMatch(/WXYZ|4729/);
      }
      const data = JSON.stringify({ flagged_input: "WXYZ", code: 4711 });
      for (const body of [data, `"${data}"`, '{"input": WXYZ', { error: data }, { message: `failed: ${data}` }, { error: { message: `failed: [${data}` } }]) {
        const lines = (await bothLog(body, "req-sk-proj-WXYZ")).join("\n");
        expect(lines).toMatch(/\(data\)|no message/);
        expect(lines).not.toMatch(/WXYZ|4711/);
      }
      const plain = (await bothLog("upstream down", "my dog WXYZ")).join("\n");
      expect(plain).toContain("upstream down");
      expect(plain).not.toContain("WXYZ");
    });

    it("does not print a stream it can't read", async () => {
      const logged = captureConsole();
      const fetch = answer('event: content_block_delta\ndata: {"text": WXYZ\n\n');
      const error = await failure(() =>
        new Anthropic({ apiKey: "k", logLevel: SDK_LOG_LEVEL, fetch }).messages.stream({ ...ask, max_tokens: 5 }).finalMessage()
      );
      expect(String(error)).toContain("WXYZ");
      expect(`${loggableError(error)} ${publicErrorMessage(error)} ${logged()}`).not.toContain("WXYZ");
    });
  });
});
