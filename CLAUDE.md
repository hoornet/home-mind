# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture

```
HA Assist (Voice/Text) → HA Custom Component (Python) → Home Mind Server (Express/TS) → LLM API (Anthropic/OpenAI/Ollama) + Shodh Memory + HA REST API
```

**Single path, no fallbacks.** All interactions flow through home-mind-server. Shodh Memory is the only memory backend (required, no SQLite fallback). LLM provider is selected via `LLM_PROVIDER` env var (default: `anthropic`).

### Home Layout Index

`TopologyScanner` (`ha/topology-scanner.ts`) runs at startup and every 30 minutes. It uses the HA template API (`POST /api/template`) with a single Jinja2 query that calls `floors()`, `floor_name()`, `floor_areas()`, `area_name()`, `area_entities()`, and `areas()` (available since HA 2024.4). Unassigned areas are derived by exclusion — areas not returned by any `floor_areas()` call.

Builds a compact `floor → room → [entity_ids]` text section and injects it into every system prompt alongside the device cheat sheet. This gives the LLM spatial awareness without tool calls — it knows which floor and room every device belongs to before reasoning begins.

**The layout is filtered, because it is re-sent with every request and `area_entities()` returns *everything*.** Two filters, in order of preference:

1. **The entities exposed to Assist** (`ha/exposed-entities.ts`). Settings → Voice assistants → Expose is the user's own list of what an assistant should see, and it is what HA's built-in conversation agent uses. It is websocket-only — not in `/api/states`, and there is no template function for it — so this is the single websocket call in the server: one request/response per scan, not a subscription, over the `WebSocket` that `undici` already ships. Behind the Supervisor proxy the endpoint is `/core/websocket`; `/api/websocket` rejects the add-on token, hence `websocketUrl()`. `LAYOUT_FROM_EXPOSED=false` opts out.
2. **The entity domain**, used only when `LAYOUT_FROM_EXPOSED=false`. Since 0.20.3 the exposure list fails closed for the layout too: an empty list gives `NOTHING_EXPOSED_LAYOUT`, which tells the model nothing is exposed and how the user fixes it, and a list that has never been read (HA still starting, no websocket) gives no layout and a rescan a minute later. Listing the house by domain instead would name devices the user kept from the assistant.

Measured on a 1,631-entity install, layout section only: unfiltered **24,476** tokens, domain-filtered **15,632**, exposure-filtered **992**.

**The exposure list bounds the tools too, not just the layout** (`ha/exposure.ts`). Home Assistant's own agent filters `states.async_all()` through `async_should_expose` once and builds both the prompt and its live-context tool from the survivors, so an entity you did not expose does not exist for the assistant. `AssistExposure` is one cached reading of that list (TTL 1 minute) handed to both the scanner and `HomeAssistantClient`. `allows` re-reads the list before refusing, paced to once per 10 s, so a newly exposed entity works on the next request. A read for an unexposed entity throws a message the model is told not to retry; a write is refused before the request is made, for the entity named in the call **and** any smuggled in through `data.entity_id` or the entity maps and lists that `scene.apply`, `scene.create` and `group.set` take (`entities`, `snapshot_entities`, `add_entities`, `remove_entities`), the speaker of `tts.speak` (`media_player_entity_id`) and the speakers of `media_player.join` (`group_members`). Voice engines (`tts.*`) are always allowed (`isVoiceEngine`): HA exposes none by default, and an engine can only be heard through a speaker, which is checked. **The list fails closed (0.20.3).** The websocket read honours `HA_SKIP_TLS_VERIFY` like the REST calls (`fetchExposedEntities(..., { skipTlsVerify })`); without it a self-signed Home Assistant could never be read and would allow nothing. An empty list allows nothing, and `jobs/nothing-exposed-notice.ts` posts a Home Assistant notification (`home_mind_nothing_exposed`) a minute after startup saying so; it is cleared at a later start once something is exposed. When the list still can't be read on the second try it posts `home_mind_exposure_unreadable` instead and keeps checking every 5 minutes until it can, then clears it. A list that has never been read (`list()` returns `null`) also allows nothing, with `exposureUnavailableMessage` instead of the not-exposed text, and is retried after 60 s. A refresh that fails mid-session keeps the last good list. Before 0.20.3 both cases meant "no opinion" and reached the whole house. Area, device, floor and label targets cannot be vetted without resolving them, so `call_service` refuses them and asks for entity ids; `script.<name>` needs that script exposed. `DeviceScanner` reads lights through the same client, so the colour cheat sheet covers exposed lights only. `TOOLS_FROM_EXPOSED=false` lets the tools reach every entity in the house (system services stay refused).

**What the assistant may call: an allowlist (`ha/service-policy.ts`, 0.20.3).** The tool handler calls `callServiceAsAssistant`, never `callService`; the server's own calls (its notifications) use `callService`. `serviceRefusal` allows only `ALLOWED_SERVICES`, everyday device control by `(domain, service)`, plus `script.<name>` (vetted by name), any `notify.*` (see `notifyRefusal`) and the older `tts.*_say`. An allowlist, not a list of blocked services: Home Assistant has too many services, integrations add their own, and some act on more than the entity they name, so add to the allowlist deliberately and never go back to blocking. A call must name what it acts on (an entity other than a voice engine, or an area/device/floor/label for the exposure check to refuse) unless its domain is in `UNTARGETED_DOMAINS` (`notify`, `shopping_list`); with the tools bounded such a call is refused when the list is empty or unread, and entity-shaped words in the fields (`mentionedEntities`, percent-decoded too) are held to the list when they exist. `notifyRefusal` refuses a `target` on the per-service notify calls (not on `notify.send_message`, whose target entity is checked as named) and the companion app's phone commands; `notifyFieldsRefusal` (also in `notifyRefusal`) holds a notification to `message`, `title` and display options under `data` (`NOTIFY_DATA_KEYS`, scalar values, no addresses or templates): nothing it opens, fetches or attaches, and `LINK_MARKUP` refuses formatting in the title and message that hides a link behind other words or fetches a picture (HTML tags with attributes, Markdown links, Slack links), since phones and the notification panel format text on their own; a plain address passes. Templates are refused in both: Home Assistant stopped filling them in for direct calls in 2024.10, and older versions fill them in after this check. `mediaRefusal` checks every media id at any depth: a `media-source://` provider must be in `MEDIA_SOURCES` (voices, radio, Jellyfin, DLNA; the local folder for audio files only, browsing allowed), and templates, Home Assistant paths and fetched addresses (http(s), rtsp, file, smb, ...) are refused; ids an integration resolves itself (`plex://`, `library://`, `spotify:`) pass. Calls carrying a `code` to an alarm or lock take an attempt per entity before anything is awaited (`takeCodeAttempt`) and stop after `CODE_ATTEMPTS` within `CODE_WINDOW_MS`; a code to an area or device is refused. A user who wants more can wrap it in a script and expose the script. This holds with `TOOLS_FROM_EXPOSED=false` too: that option opens up entities, not the system.

**What the model sees of a state.** Every state and service answer goes through `forAssistant` (`ha/assistant-view.ts`) in the tool handler: text attributes with credential-like names (not entity-id keys, so `calendar.secretary` stays, and not numbers, so `total_tokens` stays), string values carrying a credential, and coordinates are taken out, at any depth. A list of two or three numbers counts as coordinates only under a name for a place, such as `Location`, or inside what such a name holds (`PLACE_KEY`), because colours are number pairs too. Whatever the model sees it can repeat to whoever is talking to it. `callServiceAsAssistant` also passes the states a call reports as changed through `exposure.filter` when the tools are bounded (`TOOLS_FROM_EXPOSED`), since Home Assistant returns every state that changed meanwhile.

**Codes are never learned.** `matchesGarbagePattern` (`memory/fact-patterns.ts`) drops a fact that gives a code that opens something, a PIN or a password (`givesSecret` in `llm/log-input.ts`) before anything else; error, postal and other codes that open nothing are kept, and `givesSecret` is deliberately narrower than what the log hides, and the prompt tells the model not to promise to keep one. **Codes saved before 0.22.11 stay away from the model (0.22.13)**: `getFactsWithinTokenLimit` and the facts handed to extraction leave out what `givesSecret` matches, and so does every answer of `forget_memory`. `getFacts` still returns them, for `forget_memory` and `GET /api/memory/:userId`. There is no memory page here, and neither the model nor the user could tell which code is meant, so they are forgotten all together: `resolveForget` (`llm/tool-handler.ts`) offers them when the request gives or names a code (`givesSecret`, `namesCode`), unless it is the text of another memory ("The garage has a code lock"). It never compares the request with the codes themselves, so that a right guess and a wrong one get the same answer. **Only the query `ALL_CODES` deletes them, after a preview in an earlier turn**: "no, only the alarm code" makes the model call again too, so a second call about a code only asks once more, and leaves the question open so that a yes just heard still counts in that turn. Preview and result only say how many. `forget_memory` reads everything that is stored (`getFacts(userId, true)`), not the first hundred. `POST /api/memory/:userId/facts` answers 422 for a code.

**Every name is shape-checked before it reaches a URL.** `assertServiceName` (domain and service `^[a-z0-9_]+$`) runs in `callService` itself, and `normalizeEntityId` (trimmed, lower-cased, `^[a-z0-9_]+\.[a-z0-9_]+$`) in `getState` and `getHistory`, whose `filter_entity_id` would otherwise take a comma-separated list; path segments are also `encodeURIComponent`-ed. That way a name only ever addresses the endpoint it was checked for. `isVoiceEngine` (`alwaysAllowed` in `exposure.ts`) tests the whole id, not a `tts.` prefix, for the same reason.

`DEFAULT_LAYOUT_DOMAINS` is itself only a proxy for `entity_category: config | diagnostic`, which lives in the same websocket-only registry. It keeps the controllable domains, the `input_*` helpers, and the ones routinely read (`sensor`, `binary_sensor`, `device_tracker`, …). Measured against a 7,612-entity registry, 80 % of what it drops really is config/diagnostic — but it still keeps 2,470 entities a category filter would have dropped, because `sensor` and `switch` are full of diagnostic entities the domain cannot tell apart. `LAYOUT_DOMAINS` overrides the list; `LAYOUT_DOMAINS=all` disables domain filtering entirely.

If the template API fails (older HA, network error), the scanner logs a warning and injects nothing — the rest of the system works normally.

### Device Capability Index

`DeviceScanner` (`ha/device-scanner.ts`) runs at startup and every 30 minutes. It fetches all `light.*` entities, reads `supported_color_modes` attributes, and builds `DeviceCapabilityProfile` objects with pre-computed `whiteMethod` and `colorMethod`. These are formatted as a markdown cheat sheet and injected into every system prompt via `buildSystemPrompt()` / `buildSystemPromptText()`.

**White method precedence**: `rgbw`/`rgbww` → `rgbw_color: [0,0,0,255]`; `color_temp` → `color_temp_kelvin`; `rgb`/`xy`/`hs` → `rgb_color: [255,255,255]`; else → none.

**`DEVICE_OVERRIDES`** env var (JSON) allows per-entity overrides for devices with incorrect HA-reported modes (e.g. Gledopto GL-C-008P always reports `color_temp+xy` regardless of wiring). Overrides are applied after auto-detection. Fields: `whiteMethod` and/or `colorMethod`.

### Request Flow (IChatEngine.chat)

1. Load the user's facts from Shodh by tag, as many as fit `MEMORY_TOKEN_LIMIT`. The message itself never goes to Shodh, whose contextual endpoints can store what they are given
2. Refresh DeviceScanner + TopologyScanner if stale (both run in parallel via `Promise.all`)
3. Build system prompt: static part (cached via `cache_control: ephemeral` for Anthropic, plain string for OpenAI) + dynamic part (facts + datetime + home layout + device cheat sheet)
3. Load conversation history from `IConversationStore` (keyed by conversationId)
4. Stream response with tool loop (parallel tool execution)
5. Fire-and-forget fact extraction (extracts facts, replaces conflicting old ones)
6. Return response to caller

### Two LLM Calls Per Request

- **Chat**: `IChatEngine` — handles conversation + HA tool calls. Implementations: `LLMClient` (Anthropic), `OpenAIChatEngine` (OpenAI/Ollama)
- **Extraction**: `IFactExtractor` — extracts facts from conversation (async, non-blocking). Implementations: `FactExtractor` (Anthropic), `OpenAIFactExtractor` (OpenAI/Ollama)

Provider is selected at startup by `llm/factory.ts` based on `LLM_PROVIDER` config.

### Memory Architecture

- **Long-term facts**: Shodh Memory (external service, semantic search, Hebbian learning, natural decay)
- **Conversation history**: `IConversationStore` with two backends: `InMemoryConversationStore` (default, lost on restart) and `SqliteConversationStore` (persistent via `better-sqlite3`). Controlled by `CONVERSATION_STORAGE` env var (`memory` | `sqlite`). Max 20 messages/conversation. History is reply text only, with no tool calls, so the follow-up rule in `llm/prompts.ts` tells the model that; without it Haiku 5.5 reads its own correct answers as unchecked and takes them back.
- **Known users** live in their own `users` table (sqlite) / `knownUsers` set (memory) — deliberately *not* derived from conversation rows, which `cleanupOldConversations()` prunes after 24h.
- **The cleanup job touches conversations only.** Stored facts are never judged again: `fact-patterns.ts` runs before a fact is learned, and a stored one goes only when it is replaced or forgotten.
- **Entity cache**: 10-second TTL in HomeAssistantClient (invalidated after service calls)
- **Fact categories**: baseline, preference, identity, device, pattern, correction
- **Smart replacement**: Extractor identifies existing facts that new facts supersede (via `replaces` field)

## Development Commands

All commands run from `src/home-mind-server/`:

```bash
npm run dev          # tsx watch (hot reload), starts at localhost:3100
npm run build        # tsc → dist/
npm run typecheck    # tsc --noEmit
npm test             # vitest run
npm run test:watch   # vitest (watch mode)
npm run test:coverage # vitest with v8 coverage

# Single test file
npm test -- src/memory/shodh-client.test.ts

# Single test by name
npm test -- -t "can check health"
```

Requires Shodh Memory running at SHODH_URL. For local dev: `cp .env.example .env` and fill in credentials.

## Testing Patterns

Vitest with `globals: true`. Tests mock constructors using `class` syntax in `vi.mock()` factories (not `vi.fn().mockImplementation()`) because the code uses `new`. Config tests use `vi.resetModules()` + dynamic `import()` to test different env var configurations.

Integration tests (e.g., `shodh-client.test.ts`) only run when `SHODH_TEST_URL` and `SHODH_TEST_API_KEY` are set — otherwise `describe.skip`.

## Code Patterns

**ES Modules with `.js` extensions** in TypeScript imports (required by `moduleResolution: "NodeNext"` in tsconfig):
```typescript
import { loadConfig } from "./config.js";
```

**Zod validation** for all config and request schemas. Config loads from env vars via `loadConfig()` in `config.ts` — exits process on validation failure. Uses `emptyToUndefined()` helper because Docker Compose sets empty strings (not `undefined`) for unset env vars.

**HA tool definitions** are provider-neutral `ToolDefinition[]` in `llm/tool-definitions.ts`, converted to provider format via `toAnthropicTools()` / `toOpenAITools()`. Six tools: `get_state`, `get_entities`, `search_entities`, `call_service`, `get_history`, `forget_memory`. Shared execution logic in `llm/tool-handler.ts`. (The Nives fork has eleven — it adds the automation lifecycle and `list_services`. Those are deliberately not here.)

**Tool loop is capped** at `MAX_TOOL_ITERATIONS` (8) in both engines. On the final iteration the request is re-issued with tool calling disabled (`tool_choice: "none"` / `{type: "none"}`) so a stuck model produces a written answer instead of running to the client's 120s timeout. Tool arguments are parsed defensively — malformed JSON becomes a tool error the model can retry, never an exception that fails the request.

**Prompt caching**: System prompt split into static (cached) + dynamic (facts/datetime) blocks in `llm/prompts.ts`. Two variants: regular and voice (shorter). Custom prompt replaces the default identity line (opening sentence) rather than appending — this gives it maximum authority over persona. Dynamic block includes both human-readable datetime with UTC offset (e.g., `10:15 PM CET (UTC+1)`) and a raw ISO timestamp for unambiguous tool use.

**Timestamp normalization**: `normalizeTimestamp()` in `tool-handler.ts` appends `Z` to bare ISO timestamps (no timezone suffix) before passing them to HA. This prevents HA from misinterpreting timezone-naive timestamps from the LLM. All tool calls are debug-logged with `[tool]` prefix showing name, input, and elapsed time.

**What the log may hold**: people paste it into bug reports. Tool arguments go through `describeToolInput()` (`llm/log-input.ts`), never `JSON.stringify(input)`; log counts and reasons, not the text of facts or of the model's answers. `captureConsole()` (`test-console.ts`) reads every console method in tests.

**HA light service data fields**: `brightness` (0-255), `rgb_color` ([R,G,B] each 0-255), `color_temp_kelvin` (2000-6500; 2700=warm white, 4000=neutral, 6500=daylight), `hs_color` ([hue 0-360, saturation 0-100]), `rgbw_color` ([R,G,B,W] each 0-255). For white light on RGBW strips (WLED etc.), use `rgbw_color: [0,0,0,255]` — the dedicated white LED channel. `color_temp_kelvin` is accepted by HA but WLED doesn't render it correctly on RGBW strips. For non-RGBW lights, `color_temp_kelvin` works fine. Check `supported_color_modes` in entity attributes to determine which mode to use. There is no separate `set_color` service — use `light.turn_on` with data fields. These are documented in `call_service` tool description in `tool-definitions.ts`.

**White light mode selection** (by `supported_color_modes`): `rgbw` → `rgbw_color: [0,0,0,255]`; `color_temp` only → `color_temp_kelvin`; `xy`/`hs`/`rgb` (RGB-only, no white channel) → `rgb_color: [255,255,255]`. RGB-only lights (e.g. Gledopto GL-C-008P) cannot render `color_temp_kelvin` even though HA accepts it — they need explicit RGB values.

**Shodh type mapping**: Our fact categories map to Shodh memory types (e.g., `baseline` → `Observation`, `preference` → `Preference`) in `shodh-client.ts`.

**Self-signed TLS**: HA client uses undici Agent with `rejectUnauthorized: false` when `HA_SKIP_TLS_VERIFY=true`. Those requests go through the `undici` package's own `fetch` (`HomeAssistantClient.send`), never Node's global `fetch`: Node bundles its own undici of another major (Node 24 has 7, the package is 8) and rejects the package's Agent with `UND_ERR_INVALID_ARG`. That broke this path in 0.22.2; `ha/client-tls.test.ts` guards it. Note: when the server runs in Docker and connects to HA over LAN, use `http://` in `HA_URL` — HA typically only serves HTTPS via add-ons or reverse proxies (e.g. Tailscale), not on the raw LAN IP. Using `https://` against a plain HTTP endpoint causes SSL handshake failures even with `HA_SKIP_TLS_VERIFY=true`.

**Token estimation**: Uses `content.length / 4` as rough token count (4 chars ≈ 1 token) for fact budget limiting.

**JSON from LLMs**: Both fact extractors strip markdown code fences (`` ```json ... ``` ``) before `JSON.parse()` — LLMs sometimes wrap JSON responses.

**Startup sequence**: Server checks Shodh health (`memory.isHealthy()`) and exits with `process.exit(1)` if unhealthy, before Express starts listening. Graceful shutdown handles SIGTERM/SIGINT and calls `memory.close()`.

**SSE streaming**: `/api/chat/stream` sends `event: chunk` for text, `event: done` with full response, `event: error` on failure. Calls `res.flushHeaders()` immediately. Both `/api/chat` and `/api/chat/stream` use the same `llm.chat()` internally — non-streaming just omits the `onChunk` callback.

### HA Integration Gotchas (Python)

**HA conversation agent** uses `intent.IntentResponse` (not `conversation.IntentResponse`):
```python
intent_response = intent.IntentResponse(language=user_input.language)
intent_response.async_set_speech(response)
return ConversationResult(response=intent_response)
```

**OptionsFlow has no `__init__`** — passing `config_entry` to the superclass constructor breaks in newer HA versions (fixed in v0.9.1).

**Voice detection**: `satellite_id` is set (read with `getattr`, since it does not exist on older Cores), which sets `isVoice=true` on the server request. Don't key on `agent_id`: Home Assistant sets it on every routed request, typed or spoken.

**Conversation IDs**: Uses `ulid.ulid_now()` (not UUID).

**120-second timeout**: `DEFAULT_TIMEOUT = 120` for API calls because tool-using LLM responses can take 60+ seconds.

## Environment Variables

Server requires: `HA_URL`, `HA_TOKEN`, `SHODH_URL`, `SHODH_API_KEY`, plus the API key for the selected provider (not needed for Ollama).

LLM config:
- `LLM_PROVIDER` — `anthropic` (default), `openai`, or `ollama`
- `REASONING_EFFORT` — optional `none|minimal|low|medium|high`, sent as `reasoning_effort` on OpenAI-compatible calls (chat and extraction). A model that rejects the parameter with a 400 is remembered and gets it no more, so one setting is safe across models
- `ACTION_DONE_REPLY` — what the OpenAI engine answers when the model ran tools but wrote nothing (Gemini often does); default `Done.`, set it in the user's language
- `LLM_MODEL` — model ID (default: `claude-haiku-5-5`; must be set explicitly for Ollama)
- `ANTHROPIC_API_KEY` — required when `LLM_PROVIDER=anthropic`
- `OPENAI_API_KEY` — required when `LLM_PROVIDER=openai`
- `OPENAI_BASE_URL` — optional, for OpenAI-compatible APIs (Azure, local proxies)
- `OPENAI_RESPONSE_FORMAT` — optional, `json_object`. Sends `response_format: {type:"json_object"}` on **fact-extraction calls only** (chat returns prose and ignores it). Off by default because not every OpenAI-compatible provider accepts the field. Fixes empty extractor responses on strict endpoints — qwen3.x in particular. Shipped v0.15.4 (#21)
- `OPENAI_MAX_TOKENS` — optional output cap for fact extraction. The default is 4096, because a model's thinking counts too; the old 500 and 1000 lost every fact of a longer message
- `OLLAMA_BASE_URL` — optional, Ollama API endpoint (default: `http://localhost:11434/v1`)

Optional: `PORT` (default 3100), `API_TOKEN` (bearer token for auth — when set, all endpoints except health require it), `HA_SKIP_TLS_VERIFY`, `MEMORY_TOKEN_LIMIT` (default 3000), `LOG_LEVEL`, `CONVERSATION_STORAGE` (`memory` | `sqlite`, default `memory`), `CONVERSATION_DB_PATH` (default `/data/conversations.db`, only used when `CONVERSATION_STORAGE=sqlite`), `CUSTOM_PROMPT` (server-level default custom system prompt), `LAYOUT_FROM_EXPOSED` (default `true`; build the home layout from the entities exposed to Assist, falling back to `LAYOUT_DOMAINS`), `TOOLS_FROM_EXPOSED` (default `true`; bound `get_state` / `get_entities` / `search_entities` / `get_history` / `call_service` to the entities exposed to Assist, as Home Assistant's own agent does — `false` lets the tools reach the whole house), `LAYOUT_DOMAINS` (comma-separated entity domains kept in the home layout; `all` disables filtering), `TZ` (timezone for the Docker container, default `Europe/Prague` in docker-compose; Node.js uses this for `toLocaleString()` so the LLM sees correct local time)

### OpenAI-Compatible Endpoint Compatibility

The server works against any OpenAI-compatible endpoint: set `LLM_PROVIDER=openai` + `OPENAI_BASE_URL=<endpoint>/v1` + `OPENAI_API_KEY=<key>`. It doesn't know or care what's on the other end — OpenRouter, a local shim, LM Studio, a gateway. This is by design and is what keeps this repo model-agnostic.

Google Gemini is one such endpoint: `LLM_PROVIDER=openai`, `OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/`, `OPENAI_API_KEY=<AI Studio key>`, `LLM_MODEL=gemini-3.5-flash-lite`, `OPENAI_RESPONSE_FORMAT=json_object`, `REASONING_EFFORT=low`. The engine copes with the ways its stream departs from OpenAI's, none of which raise an error on their own: a tool-calling turn that ends with `finish_reason: "stop"` (the loop runs whatever tool calls arrived), parallel calls that each come whole with their own `id` and no `index` (a new id opens a new call), the `extra_content` thought signature Gemini 3 requires back on the next turn (passed through untouched), and a turn that ends in silence after a successful tool call (`ACTION_DONE_REPLY`).

Nothing here should grow provider-, tier-, or preset-specific logic — this repo is model-agnostic by design, and how Nives is powered is deliberately not its concern. See `PRODUCT_SEPARATION.md` in the project hub for the specifics.

`SHODH_DEDICATED` (default `false`, the add-on sets `true`): this Shodh serves only this server, so entries without our `home-mind` tag are removed on start and by clearing a user's memory. Leave it off when other tools use the same Shodh.

Integration tests: `SHODH_TEST_URL`, `SHODH_TEST_API_KEY`

## Authentication

Bearer token auth (`api/auth.ts`), in two kinds. `API_TOKEN`, set by the user, is required on every endpoint except `/api/health` from the first start. `API_TOKEN_AUTO`, generated by the add-on (`/data/.api_token`) or `scripts/deploy.sh` when no `API_TOKEN` is set, is required from the first request that carries it: that request writes a scrypt fingerprint of the token to `API_TOKEN_STATE_PATH` (default `/data/.api_token_confirmed`; `/state/...` in Docker Compose, a volume the non-root server can write, since the `/data` volume is root's) and enforcement survives restarts, while a new token starts unconfirmed. Until then every request passes, a wrong token included (a client may hold one from an earlier setup, and refusing it protects nothing while leaving the header out gets in) but marked `X-Home-Mind-Token: invalid` (`TOKEN_STATUS_HEADER`) so the hacs config flow can still report a typo, and `jobs/api-token-notice.ts` posts `home_mind_api_unprotected` in Home Assistant, reading the middleware's own `enforced()`. With no token at all (Docker started without `deploy.sh`, or run by hand) it posts the same notification with `OPEN_API_NOTICE`. The check repeats every 6 hours while the API is unprotected (Home Assistant drops persistent notifications on restart) and stops once the token is in use. A state directory the server cannot write is logged as an error at startup. The add-on sends the token in effect in its discovery payload, and home-mind-hacs 0.11.0+ stores it on the entry and sends it once as soon as the entry loads, so protection starts when Home Assistant restarts rather than at the next conversation (discovery checks reachability WITHOUT the token, or discovering the add-on would confirm it and lock out an entry set up by hand). With neither variable, every request passes.

- **Health endpoint** (`/api/health`) is always public, even when auth is enabled
- **Timing-safe comparison** prevents timing attacks on the token
- **HACS config flow** validates tokens against `/api/memory/{userId}` (not `/api/health`, since health bypasses auth)
- **Compressed request bodies are refused with 415** (`api/json-body.ts`, `inflate: false`). `express.json()` runs before the token check and the add-on publishes port 3100 on the host, so whatever the parser does to a body, anyone on the network can make it do; at body-parser's default that included decompressing gzip, deflate and Brotli (CVE-2026-111497 was in Node's Brotli decoder). Don't drop the option as redundant once Node is patched; `json-body.test.ts` proves the default would decode. `mountJsonBody` puts `jsonBodyErrorHandler` right behind the parser, and it answers refused bodies itself: Express 5.3's default handler logs the whole error, and body-parser puts the raw body on it, so one malformed request would copy what the user said into the log.

## API Endpoints

- `POST /api/chat` — Full response (uses streaming internally). Body: `{ message, userId?, conversationId?, isVoice?, customPrompt? }`
- `POST /api/chat/stream` — SSE streaming (`event: chunk` then `event: done`). Same body as `/api/chat`
- `GET /api/health` — Health check (always public, bypasses auth)
- `GET /api/memory/:userId` — List user's facts
- `POST /api/memory/:userId/facts` — Add fact manually
- `DELETE /api/memory/:userId` — Clear all facts
- `DELETE /api/memory/:userId/facts/:factId` — Delete specific fact
- `GET /api/conversations/:userId` — List conversations
- `GET /api/conversations/:userId/:conversationId` — Get conversation messages
- `DELETE /api/conversations/:userId/:conversationId` — Delete conversation
- `GET /api/admin/conversations` — All users + conversation summaries (auth required)

## Deployment

Docker Compose (root `docker-compose.yml`) runs two services: `shodh` (memory backend, port 3030) and `server` (API, port 3100). Server depends on Shodh healthcheck.

**Shodh Docker**: Thin wrapper around the official `varunshodh/shodh-memory` image, pinned by tag and digest. The wrapper (`docker/shodh/Dockerfile`) adds a custom entrypoint for volume permission migration. No more manual binary/library copying needed. `scripts/deploy.sh` auto-generates `SHODH_API_KEY` via `openssl rand -hex 32` if not set.

HA custom component installed via HACS from `https://github.com/hoornet/home-mind-hacs` or manually copied to `/config/custom_components/home_mind/`.

## Releasing — do not let `main` drift ahead of the latest release

This project publishes no artifact for the server (CI runs the tests since 2026-09-01, but builds nothing): **the git tag and the GitHub release are the only way a user learns a version exists.** There is nothing else to notice. That makes the tag load-bearing here in a way it isn't for the Nives add-on, where HA updates from `config.yaml` regardless.

**Since the add-on landed (2026-09-01, #29) the tag is load-bearing twice over.** `home_mind/Dockerfile` builds the server by fetching `https://codeload.github.com/hoornet/home-mind/tar.gz/refs/tags/${HOME_MIND_REF}`, defaulting to `v<version>`. An untagged version therefore **cannot be built at all** — the add-on install fails outright rather than quietly shipping stale code, which is the better failure, but it means ordering now matters:

1. Bump `package.json`, CHANGELOG, `npm test`, commit.
2. **Tag and push the tag.** The tag must exist before the next step can build.
3. Only then bump `version` in `home_mind/config.yaml` and `HOME_MIND_REF` in `home_mind/Dockerfile` to match.

Get that backwards and the add-on points at a tag that isn't there yet. CI's pin check (`.github/workflows/addon.yml`) catches both directions: on main it fails until `HOME_MIND_REF` matches the server version and the tag exists; on a pull request that bumps the server it passes with a "release pending" notice, as long as the new version is not tagged yet and the add-on still points at a released one.

It has already gone wrong. On 2026-08-09 `main` was on 0.16.1 while GitHub's *Latest release* still read **0.15.7** — four versions, including `forget_memory` (the headline feature of 0.16.0), invisible to everyone who wasn't reading commits. A Reddit post titled "Home Mind 0.16" would have sent people to a Releases page showing 0.15.x.

Every version bump, same commit or immediately after:

1. Bump `src/home-mind-server/package.json` (and `package-lock.json`) and add the `CHANGELOG.md` entry. The README needs no edit: its version badge reads `package.json` over raw.githubusercontent, and Project Status points at the badge — both derive from the source, so neither can drift. (They used to be hardcoded, and did drift; don't reintroduce a literal.)
2. `npm test` locally — CI runs the same suite on push, but the tag is cut from a commit, so run it before tagging rather than after.
3. `git tag -a v<version> -m "…"` on the commit that *is* that version, not on whatever `main` happens to be later. If several versions were pushed untagged, tag each on its own commit — `git log --oneline` and match the CHANGELOG.
4. `git push origin v<version>` then `gh release create v<version> --title "v<version> — <what changed, in plain words>" --notes-file …`.

Release notes are for someone deciding whether to upgrade: lead with why they'd care, say plainly if it's security-only, and end with whether any configuration changes are needed.

Sanity check any time you touch this repo: `gh release list --limit 1` against `package.json`. If they disagree, that's the bug.

## Known Limitations

- Single-user only (multi-user via OIDC planned)
- Conversation history lost on server restart by default (set `CONVERSATION_STORAGE=sqlite` for persistence)
- Both chat and extraction use the same model (configured via `LLM_MODEL`)
- Fact extraction sometimes stores transient state or LLM hallucinations (improvement planned)
