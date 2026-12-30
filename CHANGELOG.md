# Changelog

All notable changes to Home Mind are documented here.

## [0.22.13] - 2026-12-30

### Changed (llm/, memory/, api/)
- **Home Mind no longer uses door, alarm or Wi-Fi codes, PINs or passwords that an earlier version saved.** Since 0.22.11 it doesn't save them any more; now it also leaves out the ones it still has. If you had it tell guests the Wi-Fi password, it won't do that any longer.
- **To remove the old ones, say "forget the saved codes".** Home Mind tells you how many there are, without reading them out, and forgets them all together once you agree. Everyone has a memory of their own in the app and all voice satellites share one, so ask in both places.
- **Home Mind recognises more ways of giving a code**, also without the word code or password. It goes by how something is said, so if you ever told it a code in other words or in another language, ask it what it remembers and have it forget it.
- A few other memories with a number in them may be taken for a code, and are left out and forgotten along with the rest. If Home Mind no longer knows something like that, please tell it again in other words. It mentions this too before it forgets anything.
- `POST /api/memory/:userId/facts` answers 422 for a code or password.
- On 14 January 2027 OpenAI ends `gpt-4o`, `gpt-4.1`, `gpt-4.1-mini` and `gpt-4o-mini`, which was the example in `.env.example`. If you use one of them, please pick another model before then, such as `gpt-6-luna` with `REASONING_EFFORT=none`.

No configuration change.

## [0.22.12] - 2026-12-22

### Changed (ha/)
- **A link in a notification always shows where it goes.** The assistant can still send you a web address, but only written out in full, not behind other words. Bold text and line breaks still work.
- **A value in a notification is always filled in.** Home Assistant no longer fills in templates in a notification that is sent directly, so the assistant looks the value up and writes it out.
- GPS coordinates stay hidden from the assistant in more places, such as the address sensor of the Home Assistant phone app.

No configuration change.

## [0.22.11] - 2026-12-21

### Changed (ha/, llm/, memory/)
- **The assistant no longer saves door, alarm or Wi-Fi codes, PINs or passwords to its memory**, even when asked to, because anyone who can talk to it can hear what it remembers. Error codes and other codes that open nothing are remembered as before. The assistant recognises these by how they are said, so if one ever slips through, or you told an earlier version one, ask what it remembers and have it forget it.
- **Notifications from the assistant are plain**: a title and a message, with display options such as priority, a tag or a sound, but no links to tap, buttons, pictures or files.
- **When the assistant looks at your devices, it no longer sees access tokens or GPS coordinates**.
- When the assistant turns something on, it only hears back about devices you have exposed, as long as `TOOLS_FROM_EXPOSED` is on (the default).

No configuration change.

## [0.22.10] - 2026-12-20

### Changed (llm/)
- **The log also leaves out codes with Slovenian names**, such as koda, geslo, šifra and PIN, also in the name of a helper, such as `input_number.koda_vrata`. If you have posted a log from an earlier version somewhere public, check it for codes, and look through a new one before you post it.
- **A message that mentions a code or a password is left out of the log as a whole**, for example a notification that says "Geslo je hruska".
- If a memory can't be deleted right away, the assistant asks you to try again in a moment and says that you may have to confirm once more.

No configuration change.

## [0.22.9] - 2026-12-20

### Changed (llm/, jobs/)
- **It's harder to make the assistant forget something by accident.** If you repeat the request that started a conversation, it normally asks again instead of deleting. An empty message, or one that came in before its question, doesn't count as a yes either. If an OpenAI-compatible model says nothing when it should ask, it gets a second chance to, and `ACTION_DONE_REPLY` is kept for actions that were carried out.
- **The log leaves out what is written into text helpers**, such as `input_text.door_code`, whatever they are called. It also recognises more number helpers that hold a code, such as `input_number.alarm_pin`, and more ways of writing codes and passwords. If you have posted a log from an earlier version somewhere public, check it for codes.
- `MEMORY_CLEANUP_INTERVAL_HOURS` can be any number of hours. The longest interval is 596 hours, just under 25 days, and higher values are treated as that.

No configuration change.

## [0.22.8] - 2026-12-20

### Changed (llm/, memory/, api/)
- **A yes to forgetting counts only for the user who was asked**, also when several Home Assistant users share a conversation.
- **The log of tool calls and memories holds less of what you say.** The code sent along when a lock or an alarm is operated, what you ask the assistant to forget, and the text of memories are left out. If you have posted a log from an earlier version somewhere public, check it for codes.
- **An error from your AI provider is now a short line in the log** with the reason and, where there is one, the status, instead of the provider's whole answer. Programs that use the API get the kind of error and, where it helps, a hint such as "Check the API key".
- **The cleanup job leaves remembered facts alone.** It used to check stored facts again and could remove some. `MEMORY_CLEANUP_INTERVAL_HOURS` now only sets how often conversations with no new message for a day are removed.

No configuration change.

## [0.22.7] - 2026-12-19

### Changed (config.ts)
- **Claude Haiku 5.5 is the new default model** for the `anthropic` provider, instead of Claude Haiku 4.5. It stores what you ask it to remember more reliably, answers about as fast, and costs a tenth as much per token for requests up to 100,000 tokens. If you set `LLM_MODEL` yourself, nothing changes. To stay on the old model, set `LLM_MODEL=claude-haiku-4-5-20251001`.

### Fixed (llm/usage.ts, llm/client.ts, memory/)
- **Spoken questions about history get an answer.** A spoken answer had room for 500 tokens, and the model's thinking and its tool calls count too. Questions across several sensors often ended in silence or "I ran out of room", on the old default model as well. Spoken answers now have the same room as written ones, and the voice prompt keeps them short. `MAX_OUTPUT_TOKENS` still overrides both.
- **A message with many facts no longer loses them all.** Fact extraction had too little room for five or more facts from a model that thinks first. `OPENAI_MAX_TOKENS` still overrides the new default of 4096 on OpenAI-compatible providers.
- If you run a local model with a small context window and its server now refuses requests as too long, lower the two limits: `MAX_OUTPUT_TOKENS` for answers and `OPENAI_MAX_TOKENS` for fact extraction.
- With the `anthropic` provider, an answer cut off during a tool call now says why instead of coming back empty, and no part of an answer is dropped when the model thinks in the middle of it.

### Changed (docker-compose.yml, .env.example)
- `MEMORY_TOKEN_LIMIT` is 3000 here too, the default the documentation and the server already had. A value in your own `.env` still wins.
- Seven settings from `.env` never reached the server with Docker Compose and do now: `OPENAI_RESPONSE_FORMAT`, `OPENAI_MAX_TOKENS`, `MAX_OUTPUT_TOKENS`, `MEMORY_CLEANUP_INTERVAL_HOURS`, `LAYOUT_FROM_EXPOSED`, `LAYOUT_DOMAINS` and `TOOLS_FROM_EXPOSED`. If one of them is in your `.env`, it takes effect with this version.

## [0.22.6] - 2026-12-19

### Fixed (memory/shodh-client.ts)
- Clearing a user's memory through the API now also clears all of it when there are more than 10,000 facts and `SHODH_DEDICATED` is off. 0.22.5 stopped at 10,000 and still reported success. The add-on is not affected.

No configuration change.

## [0.22.5] - 2026-12-19

### Fixed (memory/shodh-client.ts)
- **Long-term memory now holds only the facts the assistant remembers.** Until now the server passed each message to Shodh to look for related memories, and Shodh sometimes kept a message itself. Such messages didn't show up among the memories, and "forget" didn't remove them. The server no longer passes messages to Shodh, so they no longer appear in Shodh's log either.
- Clearing a user's memory through the API now clears all of it, also when there are more than 100 memories, and returns an error if something could not be deleted.

### Added
- **`SHODH_DEDICATED`** (off by default): set it to `true` if no other tool uses your Shodh, and messages kept by earlier versions are removed when the server starts. It removes everything in that Shodh that Home Mind didn't store as a memory, so leave it off if you share Shodh with other tools. The add-on does this for you. Older backups and Shodh's own files can still hold traces of removed messages.

## [0.22.4] - 2026-12-13

### Changed (package.json, api/json-body.ts)
- **Updated libraries for Anthropic, OpenAI, Home Assistant and the web server**, including the security fixes in undici 8.14.1.
- A request that isn't valid JSON now gets a short JSON error, and the log gets one line with the reason, without the request's content.

No configuration change.

## [0.22.3] - 2026-12-05

### Fixed (ha/client.ts)
- **Home Assistant over HTTPS with `HA_SKIP_TLS_VERIFY=true` works again.** In 0.22.2 every request to a Home Assistant with a self-signed certificate failed with `fetch failed`, so the assistant could not read or control anything. Update if you use that setting; plain `http://` addresses and the add-on were not affected.

No configuration change.

## [0.22.2] - 2026-12-05

### Changed (package.json)
- **Updated libraries for Anthropic, Home Assistant and the conversation history.** With `LLM_PROVIDER=anthropic`, requests use Anthropic's API version 2026-10-21 and send your key in the `Authorization` header. Anthropic accepts it; if you send Anthropic requests through your own proxy with `ANTHROPIC_BASE_URL`, check that it passes `Authorization` on. Running the server yourself now needs Node.js 22.19 or newer; the add-on and the Docker image already use Node 24.

No configuration change.

## [0.22.1] - 2026-11-20

### Fixed (index.ts, api/listen.ts)
- **When its port is already in use, the server stops and says why.** If something else holds port 3100, for example another copy of Home Mind that is still running, the server now logs `Could not listen on port 3100` and exits, so Docker or the add-on can start it again once the port is free, rather than showing "Ready" for a server that cannot answer.

No configuration change.

## [0.22.0] - 2026-11-20

### Security (jobs/api-token-notice.ts)
- **A server with no API token at all now says so in Home Assistant.** Since 0.21.0, `scripts/deploy.sh` creates a token for Docker; a server started another way, such as `docker compose up -d` without running `deploy.sh` once, runs without one. Home Assistant now shows a notification when that is the case, explaining how to add one: run `scripts/deploy.sh` once, or set your own `API_TOKEN`, then add the Home Mind integration again with that token. It clears itself once the token is in use.
- **The "not protected yet" notice comes back every 6 hours while it applies.** Home Assistant forgets notifications when it restarts, so a single notice at startup could disappear while the API was still open. It stops once the token is in use.

### Removed (api/routes.ts, config.ts, docker-compose.yml, scripts/deploy.sh)
- **The speech-to-text and text-to-speech endpoints (`/api/stt`, `/api/tts`), the CORS setting and the optional app container are gone.** They served a companion app that was never released, so nothing that ships with Home Mind used them. Voice through Home Assistant Assist is unaffected: it runs on your Assist pipeline's own speech engines, as before.
- **The `STT_*`, `TTS_*` and `CORS_ORIGINS` settings are no longer read.** If they are in your `.env` or Docker environment, they are ignored and you can delete them. The add-on's matching options (`stt_*`, `tts_*`, `cors_origins`) are removed in its next version.
- `scripts/deploy.sh` now deploys Shodh and the server only. The `multer` and `cors` dependencies are removed with the code that used them.

No configuration change is needed. Everything else works as before.

## [0.21.0] - 2026-11-20

### Security (api/auth.ts, add-on, scripts/deploy.sh)
- **The API gets a token by default.** If you haven't set `API_TOKEN` (`api_token` in the add-on), the add-on, or `scripts/deploy.sh` for Docker, now creates one. The server requires it from the first request that carries it, so the Home Mind integration keeps working on the day you update: the integration 0.11.0 or later picks the token up from the add-on by itself and uses it as soon as Home Assistant has restarted, and from then on requests without it are refused. Until that happens, Home Assistant shows a notification saying the API is not protected yet, and a client that still sends a token from an earlier setup keeps working too. The integration's setup still tells you if the token you entered is not the server's.
- With Docker, run `scripts/deploy.sh` once after updating: it creates the token. `docker compose up -d` on its own doesn't, and the API stays open.
- If you added the integration by hand (Docker, or the add-on without discovery), remove it and add it again with the token: for Docker it is `API_TOKEN_AUTO` in your `.env`; for the add-on, accept the discovered add-on, or set your own `api_token` and use the same one in the integration. A token you set yourself is required from the start, as before.
- **Docker Compose:** the server records that the token is in use in a new `server_state` volume, so `docker-compose.yml` changed; `scripts/deploy.sh` (or `docker compose up -d`) creates the volume. `deploy.sh` also makes `.env` readable by its owner only, since it holds your Home Assistant token.
- **Does anything else talk to Home Mind directly, such as your own scripts or tools?** Once the integration uses the token, they need it too, as `Authorization: Bearer <token>`. With Docker, it is `API_TOKEN_AUTO` in your `.env`. With the add-on you can't see the generated token, so set your own `api_token` in the add-on's options and use it there; the add-on hands it to the integration (0.11.0 or later) by itself.
- Refused requests (401 and 403) now show up in the request log, and `API_TOKEN` is read without surrounding spaces.

## [0.20.3] - 2026-11-20

A security update; we recommend installing it.

### Security (ha/service-policy.ts, ha/client.ts, ha/exposure.ts)
- **The assistant sticks to everyday device control, whoever asks.** It switches and dims, works locks, covers, climate, media players and vacuums, runs your exposed scripts and scenes, sets helpers and timers, and uses your to-do lists, calendars, weather, announcements and notifications. Everything else is off-limits: restarting or stopping Home Assistant, the host, add-ons and backups, shell and REST commands, MQTT, and the services other integrations add for themselves. To let it run something beyond this, put it in a script and expose the script to Assist. This holds with `TOOLS_FROM_EXPOSED=false` too.
- **Every request has to name what it acts on.** A call that names no device is only carried out for notifications and the shopping list; anything else needs an entity you have exposed. Device and service names are also checked before they reach Home Assistant, devices named inside a call's fields are held to the same list, a notification goes to the recipients you set up, not to one the assistant picks, media plays from your music and video libraries (such as Jellyfin, Plex, DLNA servers or Music Assistant), radio stations, audio from your local media folder and streaming services, but not from camera recordings, photo libraries or web addresses, and the assistant sends an alarm or lock code only a few times in ten minutes.
- **If nothing is exposed, Home Mind reaches nothing.** Until now, exposing nothing meant there was no limit at all. Now the assistant can't see or control any device until you expose some, and a notification in Home Assistant explains how (Settings → Voice assistants → Expose). Home Assistant exposes common devices such as lights and switches by default, so most homes notice no change. While Home Assistant can't yet say what is exposed, Home Mind waits instead of guessing, tells you in a notification if that lasts, and the home layout follows the same rule.
- **A self-signed certificate works for the exposure list too.** With `HA_SKIP_TLS_VERIFY=true`, the list of exposed devices is now read with the same setting as every other request; before, it could not be read on such a setup.
- **The example configuration no longer turns off certificate checks.** `.env.example` set `HA_SKIP_TLS_VERIFY=true`; it is now a commented opt-in for a self-signed certificate on a network you trust. If you copied the old example and reach Home Assistant over `https://` with a real certificate, set it to `false` or remove it.

**Recommended: protect the API with a token.** Home Mind's API on port 3100 accepts requests without a token unless you set one. Choose a long random token, set it as `api_token` in the add-on's options (or `API_TOKEN` in `.env` for Docker Compose) and restart; then remove the Home Mind integration in Home Assistant and add it again, entering the same token. Your memories stay on the server. A later version will set this up for you.

No other configuration changes. The Home Mind add-on picks this up in its next version.

## [0.20.2] - 2026-10-31

### Fixed (llm/prompts.ts)
- **Follow-up answers hold on newer models.** Saved history keeps reply text only, so a model such as Claude Haiku 5.5 could read its own correct answer as unchecked and take it back, or look everything up again after a plain thanks. The prompt now says earlier answers were checked. On real conversations, false retractions went from 19 of 48 to 1 of 48 with an own Anthropic key and from 8 of 48 to 1 of 48 through an OpenAI-compatible service, and needless re-checks from 30 of 64 to none. It still checks again when asked. No configuration change.

## [0.20.1] - 2026-10-30

### Fixed (memory/extractor.ts)
- **Home Mind now learns facts on Claude models that think before they answer.** Models such as Claude Haiku 5.5 and Opus 5.5 send a thinking block ahead of their reply, so extraction now reads every text block rather than the first block only. Without this these models stored no new facts, and the one sign was a `Fact extraction failed` line in the log. The default model, Claude Haiku 4.5, and the OpenAI-compatible providers work as before. Checked with real requests on Haiku 4.5, Haiku 5.5, Sonnet 5.5 and Opus 5.5, not only with the tests. No configuration change.

### Security (dependencies)
- **vitest moves to 4.1.12**, which fixes two issues in its test-time mocking. It is a development tool and never part of what the server runs, so this changes nothing for a running install.

## [0.20.0] - 2026-10-29

### Security (dependencies)
- **The OpenAI SDK moves from 6.49.0 to 7.45.1.** Aikido reports three issues in the 6.x line, fixed in 7.5.0 and 7.6.0; the worst is rated as possible access to user accounts. There is no public advisory with details yet, so updating is the way to be sure. The SDK's only breaking change in 7.0 is the Node.js requirement below; no Home Mind code had to change. Checked with real requests through an OpenAI-compatible endpoint, not only with the tests: a streamed reply that looked devices up in a live Home Assistant, fact extraction, speech-to-text on a Slovene recording, and text-to-speech.

### Changed (package.json)
- **Running the server without Docker now needs Node.js 22 or newer**, because the SDK does. `engines` says so. The add-on and Docker Compose already run Node.js 24, so nothing changes there. No configuration change.

## [0.19.6] - 2026-10-29

### Security (dependencies)
- **The libraries that read requests and talk to Home Assistant are updated to their newest fixed releases:** multer 2.5.0, body-parser 2.4.0, undici 7.30.1, qs 6.17.1 and openai 6.49.0. The way Home Mind uses multer, body-parser and qs, their published issues do not apply: no upload filter is set, compressed request bodies are refused since 0.19.5, and `qs.stringify` is never called. undici 7.30.1 fixes eight issues in the client the server uses to reach Home Assistant. If you still run 0.19.4 or older, this update also closes a way for a crafted request to stop the server. Checked with real requests against a Home Assistant install (states over HTTP, the exposure list over the websocket) and a streamed reply through the OpenAI SDK, not only with the tests. No configuration change.

### Changed (api/routes.ts, config.ts)
- **Request and configuration validation moved to zod 4.** zod 3 has no release with the fix for CVE-2023-54404 (memory exhaustion while validating oversized size-limited collections). No Home Mind schema uses one, so this is housekeeping too. A 400 reply still lists the problems under `details`, but zod 4 words some messages differently. Boolean settings (`HA_SKIP_TLS_VERIFY`, `LAYOUT_FROM_EXPOSED`, `TOOLS_FROM_EXPOSED`) keep their defaults. No configuration change.

## [0.19.5] - 2026-10-23

### Security (api/json-body.ts)
- **Compressed request bodies are refused with 415.** The JSON parser runs before the API token check, and it decompressed gzip, deflate and Brotli bodies, so anyone who could reach the port could hand Node's decoders a body without a token. That is the path CVE-2026-111497 had, the Brotli flaw 0.19.4 fixed by moving to Node.js 22.23.4. The parser now refuses compressed bodies before any decoder runs, so a future flaw of that kind is not reachable that way. The Home Assistant integration sends plain JSON and is unaffected; a client of your own needs to send uncompressed JSON. No configuration change.

### Changed (Dockerfile, home_mind/Dockerfile, CI)
- **The server now runs on Node.js 24.** Node.js 22 gets security fixes until April 2027 and Node.js 24 until April 2028. The add-on builds on Node.js 24.22.1. The Docker Compose image uses `node:24-slim`; rebuild it with `docker compose build --pull`. CI now tests on Node.js 24, and `@types/node` follows. No configuration change.

## [0.19.4] - 2026-10-23

### Security (Dockerfile, home_mind/Dockerfile, CI)
- **The server now runs on Node.js 22 instead of Node.js 20.** Node.js 20 reached end of life in April 2026 and gets no more security fixes, including the October 21 security release. The most serious fix in that release is in how Node.js unpacks Brotli-compressed data, which a crafted request to the server could have used to run code. The release also updates the certificates Node.js trusts, following the eMudhra certificate authority compromise. The add-on builds on Node.js 22.23.4, the patched release. The Docker Compose image uses `node:22-slim`; rebuild it with `docker compose build --pull` so Docker fetches the current image instead of reusing an older one. If you run the server without Docker, update Node.js to 22.23.4, 24.22.1 or 26.12.1. CI now tests on Node.js 22. No configuration change.

## [0.19.3] - 2026-10-16

### Fixed (ha/exposure.ts)
- **Exposing an entity and asking again works straight away.** The exposure list was cached for the 30-minute topology scan interval, so after the assistant said an entity is not exposed, exposing it and asking again could be refused for up to half an hour. `allows` now re-reads the list before refusing (at most once every 10 seconds, so several refusals in one turn read it once), and the cache lasts one minute, so `search_entities` in a new conversation sees the change too. A read is one small websocket request, made only while the assistant is in use. The refusal now tells the model to say that asking again will work once the entity is exposed. The home layout keeps its 30-minute scan. No configuration change.

## [0.19.2] - 2026-10-16

### Fixed (ha/exposure.ts, ha/client.ts)
- **Announcements check the speaker, not the voice engine.** `tts.speak` names the voice engine in `entity_id` and the speaker in `media_player_entity_id`. Since 0.19.0 `call_service` checked the engine and never looked at the speaker. Home Assistant exposes no `tts` entity by default, so every announcement was refused, while the device that actually plays went unchecked. Voice engines are now always allowed (and `search_entities` finds them), and the speaker must be exposed; so must every speaker passed to `media_player.join` in `group_members`. The home layout is unchanged. No configuration change.

## [0.19.1] - 2026-10-15

### Fixed (ha/client.ts)
- **Scenes and groups set up through `call_service` now stay within what you exposed to Assist.** 0.19.0 bounds `call_service` by the exposure list for every entity named in `entity_id`, `data.entity_id` or a nested `target`, but three services take entity ids under other keys: `scene.apply` and `scene.create` take `entities` as a map keyed by entity id, `scene.create` takes `snapshot_entities`, and `group.set` takes `entities`, `add_entities` and `remove_entities`. Those ids are now checked too, so the model cannot reach an unexposed entity by putting it in a scene or a group. Only values shaped like an entity id count, since other integrations use the same key names for other things; they are lower-cased first, as Home Assistant does, so `Light.Hall` is checked as `light.hall`. No configuration change; `TOOLS_FROM_EXPOSED=false` still lifts the limit.

## [0.19.0] - 2026-10-06

### Changed (ha/exposure.ts, ha/client.ts)
- **The assistant now reaches only the entities you exposed to Assist, the way Home Assistant's own agent does.** Since 0.17.0 the home layout has been built from the Assist exposure list, but the tools were not: `get_state`, `get_entities`, `search_entities`, `get_history` and `call_service` read the full state list, so the model could still list and switch entities outside what you had exposed. One cached reading of the exposure list, refreshed every 30 minutes like the layout, is now shared by the layout and the tools, so the two cannot disagree. A read of an unexposed entity returns a message that tells the model not to retry; a service call is refused before it leaves, for the entity named in the call and for any passed through `data.entity_id`, a nested `target`, a comma-separated list, or `entity_id: all`. Area, device, floor and label targets cannot be checked without resolving them, so they are refused too and the model is asked for entity ids; `script.<name>` runs only if that script is exposed. A list that cannot be read, or a home that exposes nothing, filters nothing, and a refresh that fails keeps the last good list rather than widening. Three things to know: an exposed group or light group still acts on all its members, because Home Assistant expands the target after this check; an entity exposed while the server is running is picked up at the next refresh, within 30 minutes, or on restart; and the light capability cheat sheet now covers exposed lights only. `TOOLS_FROM_EXPOSED=false` (add-on option `tools_from_exposed`) restores the old reach, and `layout_from_exposed` is an add-on option now too. Contributed by @PeterLinuxOSS (#43).

### Fixed (llm/openai-client.ts, llm/reasoning-effort.ts, memory/openai-extractor.ts)
- **Google Gemini works through its OpenAI-compatible endpoint, and so does any endpoint whose stream departs from OpenAI's in the same ways.** With `LLM_PROVIDER=openai` and `OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/` every failure used to be silent: a tool-calling turn ends with `finish_reason: "stop"`, so the tools were never run and the reply came back empty; parallel calls arrive whole with their own `id` and no `index`, so they were glued into one and rejected with a bodiless 400; Gemini 3 attaches a thought signature in `extra_content` and rejects the next turn unless it comes back; and after a successful tool call the model often ends the turn without a word. The engine now runs whatever tool calls arrived regardless of the finish reason, keeps calls apart by id, passes `extra_content` back untouched (and omits it when absent), and answers a silent turn after tools that all succeeded with `ACTION_DONE_REPLY` (default `Done.`; set it in your language). A failed tool, a content filter or a hit output cap keep their own diagnosis. New `REASONING_EFFORT` (`none|minimal|low|medium|high`) is sent as `reasoning_effort` on chat and extraction calls; thinking models count it against the output cap, so voice turns want it low. A model that rejects the parameter with a 400 is remembered per endpoint and model and gets it no more, so one setting is safe across models. No Gemini provider was added: the repo stays model-agnostic and Gemini appears only in the docs and `.env.example` as one more endpoint. Add-on options for the two settings follow in a later add-on version. Contributed by @PeterLinuxOSS (#44).

### Improved (ha/client.ts, ha/topology-scanner.ts)
- **Entities are found across accents, and the home layout names them.** An `entity_id` is ASCII by construction, so a query in the user's own language ("garáž") could never match the entity slugged from it (`garaz_dvere`), and a friendly name is whatever the installer typed, accented or not. `search_entities` now folds accents on both sides, so "Spálňa" and "spalna" compare equal. The layout lists each entity as `switch.flush_1d_relay (Garage Door)` instead of the bare id, since the name is the only thing tying the id to the words a user says; an entity without a name stays a bare id, a line break or comma in a name collapses to a space, and an area too big to render with names falls back to bare ids before 0.18.1's last resort of skipping it. Contributed by @PeterLinuxOSS (#45).

### Security (deps)
- **multer goes to 2.4.0 (CVE-2026-88932).** An aborted multipart upload could leave orphaned files on disk with `diskStorage`. Home Mind uses memory storage for `POST /api/stt`, so it was not affected (#41).
- **undici goes to 7.29.1**, clearing nine advisories in its WebSocket, cache and decompression paths. Home Mind uses undici's `WebSocket` for the one websocket call that reads the exposure list (#42).

## [0.18.3] - 2026-09-17

### Security (deps)
- **proxy-addr goes to 2.0.8, clearing CVE-2026-90711.** The resolver behind Express's `req.ip`/`req.ips` accepted an IPv4-mapped IPv6 trust subnet carrying an IPv4-sized prefix — `::ffff:10.0.0.0/8` where `/104` is meant — and read it as trusting every IPv4 address, which lets any unauthenticated client set `X-Forwarded-For` at will and defeats anything built on the client IP. Home Mind never calls `app.set("trust proxy", ...)`, so the vulnerable path was unreachable here regardless of version. 2.0.8 rejects the undersized prefix outright, which is the part worth having: it closes the hole for whoever adds a `trust proxy` line later, where 2.0.7 would have accepted the wrong notation silently.

### Changed (docs)
- The README states that Home Mind is in early access.

## [0.18.2] - 2026-09-11

### Security (api/routes.ts, deps)
- **Closes GHSA-535w-7cp7-47q4, a denial of service through multipart field names.** A single request with a field name such as `items[4294967294]` made `append-field` allocate a maximum-length sparse array, and a second field on the same base then converted it by walking the whole length — synchronously, so the process stopped answering anything else. The affected endpoint is `POST /api/stt`, which is behind the API token when one is configured and open when one is not. multer goes to 2.3.0, **and** `fieldArrayIndexLimit` is now set: the upgrade alone fixes nothing, because multer defaults that option to `Infinity` and only enforces it when the key is explicitly present. It is set to `0`, since this endpoint carries `audio` and `language` and no field name it accepts contains a bracket. The limit is exported and exercised against real multer in a test, because the option reads as redundant next to the dependency bump and removing it would reopen the hole with no visible symptom.
- vitest and @vitest/coverage-v8 go to 4.1.11, clearing two moderate advisories in `@vitest/mocker`.

## [0.18.1] - 2026-09-10

### Fixed (ha/topology-scanner.ts)
- **Large homes get a layout again.** On an install with several thousand entities every topology scan failed with `Template output exceeded maximum size of 262144 characters`, so the assistant had no idea which room anything was in (#34: 9059 entities rendered about 283 KB against Home Assistant's 256 KB cap). The layout was fetched with a single template that asked each area for its complete entity list, and the domain filter that would have trimmed it ran afterwards, in TypeScript, where it could not help a render that had already failed. The filter now runs inside the template, and the layout is fetched in two steps — the shape of the home, then entities for a batch of areas — with the batch halved whenever a render still comes back too big. Filtering alone would have left that house only 27% under the cap; batching is what makes it safe at any size. An area too large to render on its own is skipped with a warning instead of costing the whole layout. When entities are exposed to Assist, the in-template filter uses the domains present in that list rather than the defaults, so an exposed entity outside the default domains is not dropped before the exact filter sees it.

## [0.18.0] - 2026-09-04

### Fixed (llm/history-summary.ts, llm/tool-handler.ts, ha/client.ts)
- **Trend questions now see every reading.** `get_history` used to hand the model an even sample of at most 200 rows, one reading per 50 minutes across a week, so an hour-long spike contributed about one sample and a question like "why does the air quality spike every evening" could not be answered from the data with any output budget. Long ranges now come back as buckets that cover every reading (min, max and mean per interval for numeric sensors, dominant state and change count for on/off ones), sized so a week is hourly, at fewer tokens per sensor than the sample cost. Short ranges are still returned raw. The tool description tells the model which shape it is holding and how to zoom in. The history call also asks Home Assistant for `minimal_response`, since attributes were serialized onto tens of thousands of rows only to be discarded.

### Fixed (llm/usage.ts, llm/client.ts, llm/openai-client.ts, config.ts)
- **A cut-off answer says so, and long answers get room to finish.** The default written ceiling goes from 2048 to 8192 tokens. That budget is shared with a reasoning model's hidden thinking, and the thinking grows with the prompt: on a real house an analytical question across a dozen sensors built an 81k-token prompt and the model spent its entire allowance thinking, writing not one visible word. A ceiling is not a reservation, so short answers cost what they always did. `MAX_OUTPUT_TOKENS` (add-on option `max_output_tokens`) overrides it. A reply that ran out of room but had written something used to be delivered silently, because the integration returns text whenever there is any; both engines now end such a reply with a sentence saying so, kept to a few words when spoken. Streamed OpenAI-compatible calls now request the usage breakdown, so an empty reply can be blamed on reasoning only when the provider actually reports reasoning tokens, instead of on which spelling of the cap parameter the model accepted. Every cap hit is logged with the numbers (`[llm] output cap reached: cap= prompt= completion= reasoning= visible_chars= tool_calls=`), and at debug level so is every successful turn.

### Fixed (src/ha-integration)
- **A question typed into Assist is not a spoken one.** The integration decided "spoken" from `agent_id`, which modern Home Assistant sets on every routed request, so every question ran under the 500-token spoken ceiling and the brief voice persona regardless of how it arrived. It now keys on `satellite_id`, which Home Assistant sets only for voice satellite entities (Voice PE, ESPHome and Wyoming), the one case where the reply is certain to be read aloud. Speaking into the phone counts as written, so a long spoken answer is read out in full rather than cut short, as Home Assistant's own conversation integrations behave. The same fix ships in home-mind-hacs 0.10.2, which is what an installed integration actually runs.

All three carried over from Nives 2.5.8 and 2.5.10, where they were found on a live house.

## [0.17.1] - 2026-09-04

### Fixed (ha/client.ts, llm/tool-definitions.ts)
- **Services that answer with data now work through `call_service`: forecasts, calendar events, to-do items, media search.** Home Assistant expects a call to such a service to say up front that it wants the answer, by adding `?return_response`, and rejects the call otherwise; it equally rejects the parameter on a service that has no answer to give. Home Assistant's own service catalog declares which is which, so the client now reads it (cached for five minutes, best-effort) and adds the parameter exactly where a response is supported. The tool result then carries `service_response` alongside the changed states. "Will it rain tomorrow?" is answered from `weather.get_forecasts`, which on modern Home Assistant is the only place the forecast lives, rather than from today's cloud cover. Device commands are sent exactly as before, and a catalog that cannot be read falls back to the plain call. The tool description tells the model where forecasts live. Same fix as Nives 2.5.12 (nives#64).

## [0.17.0] - 2026-09-04

### Improved (ha/topology-scanner.ts, ha/exposed-entities.ts)
- **The home layout now contains what you exposed to Assist, not every entity in the house.** The layout goes into every system prompt, and on a large install it was the single biggest recurring cost of a request: one 1,631-entity home measured 24,476 tokens of layout per message. Home Assistant already has the user's own answer to "what should the assistant see": the entities exposed under Settings, Voice assistants. The server now reads that list over one websocket call per scan and builds the layout from it, which took that same home to 992 tokens and 75 entities, the ones the user actually chose. When the list cannot be read (an older Home Assistant, a token without websocket access, or a home that exposes nothing) the layout falls back to a fixed set of device domains that people ask a voice assistant about, so it is never empty. `LAYOUT_FROM_EXPOSED=false` skips the websocket; `LAYOUT_DOMAINS=all` restores the old unfiltered layout, and a comma-separated list sets your own. One change in default behaviour to know about: config-style entities such as `button`, `number`, `select` and `update` are no longer in the layout unless you expose them or set `LAYOUT_DOMAINS`. Contributed by @PeterLinuxOSS (#33), with the scanner's first tests.
- **An empty room no longer leaves an empty heading behind.** The layout decided whether it had anything to show before filtering, so a narrow filter could print the layout header with no rooms under it. Emptiness is now judged after filtering.

### Maintenance
- Dependency updates for `qs` and `express` (#32).

## [0.16.5] - 2026-08-29

### Improved (llm/prompts.ts)
- **The assistant keeps to your language on one-word messages.** A short message like "tv", a number, or a bare "ok" doesn't say what language you're speaking — and in a home where devices and rooms are named in another language, the model could take the device names as its cue and answer in that language. The prompt now spells it out: too short a message is not a language choice, entity names are data, and the conversation's language holds until you genuinely switch. Applies to both the chat and voice prompts.
- **Short follow-ups stay on topic.** Ask about something, then follow with "what about now?" — the assistant re-checks that same thing and answers with fresh data, instead of offering a list of everything discussed so far. It asks which topic you meant only when its previous reply covered several.

### Fixed (api/routes.ts)
- **`conversation.process` without a `conversation_id` works now.** Home Assistant's integration serializes a missing conversation id as an explicit JSON `null`, and the request schema's `.optional()` covers an *absent* key but not a null one — so every such call was rejected with a 400 before the model was ever invoked. Voice and the Assist dialog always carry an id and were unaffected; service calls and automations were not. The schema now accepts `null` and treats it as "no conversation in flight" (`userId` had the same latent shape and is covered too), and any client that sends the key conditionally keeps working unchanged.

### Changed (llm/prompts.ts)
- **Repeat turns are cheaper: the unchanging parts of the prompt are now cacheable.** Prompt caching is a prefix match, and the per-request timestamp used to sit *ahead* of the home layout and device cheat sheet — the largest stable content in the prompt — so providers re-billed them on every turn. The prompt is now ordered least-volatile-first: identity and instructions, then the home description in its own cache block (Anthropic path) or ahead of the volatile tail (plain-text path for OpenAI-compatible endpoints), then timestamps and retrieved facts last. Same content, same answers; on providers with prompt caching the home description is now read from cache on repeat turns, and the saving grows with the size of your home.

276 tests, up from 266.

## [0.16.3] - 2026-08-19

### Fixed (llm/token-cap.ts, llm/openai-client.ts, memory/openai-extractor.ts)
- **OpenAI's newer models work again.** GPT-5-family and o-series models reject `max_tokens` outright — `400 Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.` — and both OpenAI-backed paths sent the old spelling: the chat engine and the fact extractor. Pointing `LLM_PROVIDER=openai` at any of those models failed before the model was ever invoked.

  Switching spellings globally was not an option: every other OpenAI-compatible endpoint Home Mind supports — Ollama, LM Studio, llama.cpp, Azure, gateways — still expects `max_tokens`, and being model-agnostic means never breaking the local path to fix the hosted one.

  Matching on model names would have been wrong rather than merely brittle. The accepted parameter belongs to *whoever serves the model*, not to the model: a normalising gateway will accept `max_tokens` for a model that rejects it upstream, so the same model id needs different parameters at different base URLs. A name list would also need editing on every OpenAI launch.

  So `withTokenCap()` negotiates instead. It sends `max_tokens`; if the endpoint objects, it sends the request again with `max_completion_tokens` and remembers the answer for that model for the life of the process. Endpoints that work today send byte-identical requests. Affected ones pay one rejected request per model per restart — no tokens are billed, since it fails before inference. Retrying is safe on the streaming path because the 400 arrives on the initial request, before any chunk reaches the caller. Detection is deliberately narrow (status 400 with `param: "max_tokens"` and `code: "unsupported_parameter"`, or a message naming `max_completion_tokens`), so an unrelated 400 — bad model id, malformed tool schema — still surfaces unchanged.

### Changed (llm/openai-client.ts)
- **A truncated reply on a reasoning model now says what actually happened.** On these models the output cap also covers hidden reasoning tokens, so a long deliberation can exhaust the budget before a single visible word is written. The `MAX_TOKENS_TRUNCATED` hint previously blamed prompt size in every case; when we know the endpoint wanted `max_completion_tokens`, it now points at reasoning effort instead. The cap itself is unchanged at 2048 (500 for voice).

266 tests, up from 254.

## [0.16.2] - 2026-08-09

### Fixed (memory/fact-patterns.ts, memory/extraction-prompt.ts)
- **Forgetting no longer leaves a tombstone behind.** Deleting a fact removed the content, but the turn that did it is itself extractable — "forget that my canary word is bumblebee" / "Forgotten." — so the extractor stored a *new* fact about the forgetting: `User no longer wants their test canary word remembered`, `User confirmed deletion of the bedroom cooling automation`. Observed live in a real memory store, where they had accumulated quietly and were being read back on recall. A memory asserting that something is not remembered is worse than no memory at all.

  Two layers, because the prompt alone is not enough on small local models. The extraction prompt now states the rule as NEVER, with three worked BAD examples; `MEMORY_META_PATTERNS` catches them deterministically regardless of the model.

  The pattern is deliberately narrow. `matchesGarbagePattern()` is also applied **retroactively** by `MemoryCleanupJob`, so anything it matches is deleted from every existing memory store on the next sweep — a loose pattern would silently destroy real facts. Positive verbs (remember/retain/store) only count when explicitly negated, and "asked … to" only counts alongside a delete verb, so `User asked me to remember that 100 ppm is normal` survives while `You previously asked me not to retain your canary word` does not. The test file pins a regression set of twelve real facts taken verbatim from a live store.

  Existing tombstones are cleared by the cleanup job, which runs 30s after start and every 6h thereafter — no user action needed.

254 tests, up from 233.

## [0.16.1] - 2026-08-08

### Added (api/routes.ts)
- **The server now logs which custom prompt is actually in effect.** A client can send `customPrompt` per request and it overrides the server-level `CUSTOM_PROMPT` (`parsed.data.customPrompt ?? defaultCustomPrompt`), but nothing said which one won and the effective prompt was never logged at any level — so a correct value in one place could sit doing nothing while the other silently took precedence, invisible from outside the process. `[persona] …` now names the source, previews the first 60 characters, and says explicitly when the server-level prompt is being overridden. Logged once and again only when it changes, so it doesn't repeat per message.

## [0.16.0] - 2026-08-08

### Added (llm/tool-definitions.ts, llm/tool-handler.ts, memory/fact-resolution.ts, llm/forget-confirmations.ts)
- **`forget_memory` — a sixth tool, so a memory can be removed by asking.** Until now deletion existed only as REST endpoints (`DELETE /api/memory/:userId/facts/:factId`), which nobody talking to Assist can reach, so "forget that I like 21°C" had nowhere to go. Now: *"forget that my canary word is bumblebee"* → the assistant quotes the exact stored fact back and waits → *"yes"* → deleted.

  The tool takes a **content query, never a fact id**: ids are not shown to the model, and tool results are never persisted to conversation history, so an id could not come back on the confirming call anyway. Resolution is deterministic and server-side (`memory/fact-resolution.ts`) — exact normalized match first, then Dice similarity over token sets; several close matches return candidates and delete nothing.

- **Server-enforced two-call confirmation (`llm/forget-confirmations.ts`).** The first call only previews; a later call in a *different* turn commits. This required threading conversation continuity into the tool layer for the first time: `handleToolCall` now takes a `ToolContext` carrying `conversationId`, a per-turn `turnId`, the `userId` and the memory store, and both engines create exactly one context per turn.

  The gate keys on the **resolved fact's normalized content**, not on the model's wording (which it changes freely between turns) and not on the fact id (the extractor can delete and re-add the same text under a new id in between, which an id-keyed gate would read as a mismatch and re-preview forever). Without conversation continuity — a one-shot API call, say — the tool **refuses** rather than deleting, because there is nobody to confirm with and a deleted memory does not come back.

### Fixed (llm/tool-handler.ts)
- **Post-turn extraction no longer re-learns what was just forgotten.** The extractor runs over each turn's transcript, and "forget that my name is Alex" is a transcript containing "my name is Alex" — so the fact reappeared moments later under a fresh id. Extraction now filters against the memories the turn touched.

  The filter asks *which words changed*, not *how similar are these*, because similarity cannot tell the two cases apart: a replacement ("…canary word is honeybee") and a restatement ("The user's canary word is bumblebee") score identically against the forgotten text. A replacement drops a meaningful word and puts another in its place; a restatement keeps them all. Digits count as meaningful however short, or swapping 21 for 23 reads as no change — and temperatures, times and thresholds are most of what this stores.

### Notes
- Ported deliberately from the sibling add-on rather than copied: the confirmation gate here is memory-scoped (there are no automations in this project), and the design carries the fixes that project learned in production — content-keyed identity, the numeric-aware filter, refusing without a conversation, and reporting "already forgotten" when the extractor removed the fact before the user confirmed.

## [0.15.9] - 2026-08-05

### Security
- **undici 7.28.0 → 7.29.0**, clearing five advisories published this week (one high: cross-user information disclosure and parse-time crash via degenerate private cache directives; four moderate: CRLF injection via blob-like body type, cookie attribute injection, cache-control whitespace disclosure, retry-interceptor response desynchronization). undici is the HTTP client used for Home Assistant API calls. Lockfile-only change — the `^7.28.0` range already covered it. `npm audit` reports 0 vulnerabilities.

## [0.15.8] - 2026-08-05

### Fixed (memory/extraction-prompt.ts)
- **Few-shot example names no longer leak into stored memory.** The extraction prompt's identity-category examples used real names ("my name is Jure", "I'm also called Hoornet"). Small local models sometimes copy a few-shot example verbatim into real output, so an Ollama-class extractor could store "User's name is Jure" as an actual fact — which then rides into every system prompt via memory injection and resists conversational correction, since nothing the user says outranks a "remembered" fact. Examples now use generic placeholders. Reported against the Nives fork (hoornet/nives#54); the same prompt text existed here.

## [0.15.7] - 2026-07-25

### Fixed (llm/client.ts, llm/openai-client.ts)
- **Tool-call loops are now bounded.** Both chat engines looped on `stop_reason === "tool_use"` / `finish_reason === "tool_calls"` with no iteration cap. A model that gets stuck — re-searching entities, retrying a tool whose result it misreads as a failure — would keep calling until the HA integration's 120-second client timeout, producing nothing and, on a metered API, spending real money to do it. Capped at 8 round-trips (`MAX_TOOL_ITERATIONS`); the final pass re-issues the request with tool calling disabled (`tool_choice: "none"` / `{type: "none"}`) so the model has to answer in words instead of timing out silently.

### Fixed (llm/openai-client.ts)
- **Malformed tool arguments no longer fail the whole request.** `JSON.parse(tc.function.arguments)` ran unguarded inside a `Promise.all`, so a single truncated or non-JSON argument blob rejected the entire chat request as a 500. Small local models (the common Ollama case) emit these routinely. The parse failure now comes back as a normal tool error the model can recover from on the next turn.

### Fixed (memory/conversation-sqlite.ts)
- **The periodic fact-cleanup job no longer skips everyone.** `getKnownUsers()` was `SELECT DISTINCT user_id FROM messages`, but `cleanupOldConversations()` prunes messages older than 24 hours — so any user who hadn't chatted that day disappeared from the list, and `MemoryCleanupJob` logged "No known users" and did nothing. Users are now tracked in their own durable `users` table, matching what `InMemoryConversationStore` already did correctly with its `knownUsers` set. Existing databases are backfilled from whatever messages remain on first start. Affects `CONVERSATION_STORAGE=sqlite` only.

### Security
- Ships the dependency fixes that landed after 0.15.6 but were never tagged: **vitest 4.0.18 → 4.1.8** (critical, GHSA-5xrq-8626-4rwp), **tsx → ^4.22.4** pulling esbuild 0.28.1 (high-severity advisory), plus `undici`, `multer`, `uuid`, `qs`/`express` bumps. Anyone installing from the 0.15.6 tag was still on the vulnerable versions.
- Additionally clears **postcss** path-traversal (high, GHSA-r28c-9q8g-f849) and **body-parser** DoS via silently-disabled size enforcement (GHSA-v422-hmwv-36x6). `npm audit` now reports 0 vulnerabilities.

### Changed (docs)
- Stale "HomeMind PRO" strings corrected to "Home Mind" (OpenRouter `X-Title`/referer, usage-limit notification), and the usage-limit copy reframed for OSS/BYOK rather than a paid service. Easy Install section now points at the Nives add-on instead of a dead repo URL.

## [0.15.6] - 2026-05-13

### Added (prompts.ts)
- **`localMidnightIso` field** on `formatDateTimeWithOffset()`'s return shape. The dynamic prompt block now includes a `Local midnight today (UTC)` line with an unambiguous ISO timestamp the LLM should use as `start_time` for "today's X" history queries. Previously the model would infer "today" from the date string and end up sending `2026-05-13T00:00:00Z` — which is midnight UTC, **not** midnight local. For CEST that meant skipping the first 2 hours of the local day; for EST it would pull 5 hours of *yesterday* into "today". The injected value is computed from the runtime's local TZ, so it works correctly for every offset (including half-hour ones like UTC+5:30).

### Changed (prompts.ts)
- **Tightened the "when did X start today?" rule** to a prescriptive universal principle. Previously the prompt said *"the first non-zero reading is usually pre-dawn sensor noise; pick when the value crosses a meaningful threshold OR describe the ramp"* — which models interpreted as advisory and often did both (correctly describing the ramp **and** still naming the first non-zero datapoint). The new wording is:
  > NEVER report the first non-zero datapoint as the start time. It is almost always idle current, sensor noise, or a recorder artifact — not real activity. Either find when the value first crossed ~10% of today's peak observed value, or describe the ramp shape without naming a specific start. The data's own shape — not absolute clock times — defines when something meaningfully started.
- This generalizes to any rate/power/flow sensor (solar inverters, water meters, motion-cumulative, miners, HVAC, etc.) and avoids latitude/season-specific clock-time hardcoding.

### Why
Two distinct bugs surfaced in the same real-HA query: (1) the model querying with midnight UTC instead of local midnight, and (2) reporting an inverter idle reading at 4:14 AM as "solar started at 4:14 AM" despite the previous "describe the ramp" advisory. Fix #1 is structural (the model can no longer get the local-day boundary wrong). Fix #2 is prescriptive (the model cannot interpret "describe the ramp" as additive to naming a pre-dawn timestamp).

## [0.15.5] - 2026-05-13

### Added (system prompt)
- **"Entity discovery — don't give up before searching"** section instructs the model to try `search_entities` with relevant keywords (system word, brand, domain, room name, device type) before declining to answer. Addresses a real-HA pattern observed during cheap-tier piloting where models would say "I don't have that tool" for things like solar production rather than searching for the entity first.
- **"Today's X / past-data queries"** section gives explicit guidance on two failure shapes:
  - For **daily totals**, use `get_history` over today's range — not the instantaneous current state of a `sensor.*_current_power` entity.
  - For **"when did X start today?"** on noisy sensors (solar inverters, motion-cumulative, water meters), the first non-zero reading is often pre-dawn sensor noise or idle current. Report when the value crosses a meaningful threshold, or describe the ramp in plain language.

Both new sections appear in `SYSTEM_INSTRUCTIONS` (full) and `VOICE_INSTRUCTIONS` (compact) in `src/llm/prompts.ts`. Total cost: ~250 extra tokens per conversation (cached via prompt caching where supported).

### Why
Observed failures during real-HA cheap-model piloting: (a) Mistral-Small declining solar production questions without trying `search_entities`; (b) cheap models reporting "0 produced today" because they read instantaneous power instead of daily history; (c) the "4:13 AM solar start" mistake (84W pre-dawn reading reported as the day's start). All three are addressable on the prompt side and lift any model running through Home Mind, not just one.

## [0.15.4] - 2026-05-13

### Added
- **`OPENAI_RESPONSE_FORMAT` env var** (closes [#21](https://github.com/hoornet/home-mind/issues/21)). When set to `json_object`, the OpenAI-compatible fact extractor sends `response_format: { type: "json_object" }` on every extraction call. Required by some OpenAI-compatible providers (notably `qwen3.6:27b` via Ollama, per @rgnyldz's report) that otherwise return empty content. Unset by default → behaviour unchanged for providers that don't need it.
- **`OPENAI_MAX_TOKENS` env var.** Override the fact extractor's `max_tokens` (default `1000`). Only affects the extractor — chat keeps its `isVoice`-based defaults (500/2048). Useful when a local model truncates JSON output at the default ceiling. Thanks to @rgnyldz for surfacing the underlying need.
- **Structured `error` field on `ChatResponse`** — when chat returns no text and no tool calls, the server now emits `{ code, hint }` instead of a silent empty response. Codes: `EMPTY_CONTENT`, `MAX_TOKENS_TRUNCATED`, `CONTENT_FILTERED`.
- **HA integration surfaces `error.hint` directly to the user** (`src/ha-integration/custom_components/home_mind/conversation.py`). The previous fallback string — "I received your request but got no response." — was indistinguishable across very different failure modes (model returned nothing, max_tokens truncation, content-filter block, shim/proxy returning non-streaming responses). Users now get a specific hint about what to check, surfaced directly in HA Assist.

### Why
The generic fallback string had been around since the first integration, and it hit at least two distinct failure modes we know of: @rgnyldz's qwen3.6:27b case (missing `response_format` hint) and our own FunctionGemma testing (shim returning non-streaming JSON instead of OpenAI SSE chunks). Both surfaced the same opaque message in HA Assist, making the problem far harder to diagnose than it needed to be. The shape now distinguishes failure modes and surfaces fixable hints to the user.

## [0.15.3] - 2026-05-11

### Fixed
- **`get_history` tool calls with explicit timezone offsets no longer 400.** When the LLM passed `start_time` / `end_time` containing a `+HH:MM` offset (e.g. `2026-05-11T09:46:47+02:00`), the `+` was interpolated raw into the request URL. HA's HTTP layer (aiohttp) decodes `+` as space in query strings, so the timestamp arrived as `2026-05-11T09:46:47 02:00` and HA rejected it with `400: Invalid end_time`. Any model smart enough to include its local TZ hit this — observed first with `mistralai/mistral-small-3.2-24b-instruct` retrying 8+ times before giving up. All interpolated values in `getHistory()` are now run through `encodeURIComponent`. Regression test added in `src/ha/client.test.ts`. Thanks @hoornet (real-HA pilot) for the smoking-gun log.

## [0.15.2] - 2026-05-11

### Security
- **Refreshed npm dependencies to pick up upstream security patches.** `npm audit fix` lifted `multer` (CVE: DoS via uncontrolled recursion / resource exhaustion / incomplete cleanup), `undici` (CVE: WebSocket parser overflow, CRLF injection, request smuggling, unbounded WebSocket/dedup memory consumption, server_max_window_bits validation), `path-to-regexp` (ReDoS, transitive via express), and `qs` (arrayLimit bypass, transitive via express) inside their existing semver ranges. Dev-only chains (`vite`, `postcss`, `rollup`, `picomatch` via vitest) were updated in the same pass. No `package.json` edits, no API or behaviour changes — pull this if you build the server locally and want a clean `npm audit`.

## [0.15.1] - 2026-04-29

### Fixed
- **More forgiving fact-extractor JSON parsing.** Some OpenAI-compatible models (notably `qwen3.6:27b`, but also a few Phi/Gemma variants and the occasional `gpt-4o-mini` response) emit either a single JSON object instead of a `[...]` array, or append trailing prose after the JSON. Strict `JSON.parse` + `Array.isArray` would drop every fact in those cases — silently, since extraction runs fire-and-forget. The extractor now (a) wraps a single object into a one-element array, and (b) falls back to a regex slice (`/\[[\s\S]*\]/`) when the raw response isn't pure JSON. Failures still log a one-line warning with the first 200 chars of the raw response so it's diagnosable from `LOG_LEVEL=debug`. All existing input shapes parse identically — the change is strictly additive. Thanks to @rgnyldz ([#20](https://github.com/hoornet/home-mind/issues/20)) for the diagnosis and the diff that motivated this fix.

## [0.15.0] - 2026-04-21

### Fixed
- **Recall now reliably retrieves stored facts.** The chat path previously used Shodh's `proactive_context` (graph-based spreading activation) as the sole retrieval source when a user message was present. When activation didn't fire — typos in the query, cold memories, weak semantic links — facts were omitted from the system prompt and the LLM replied "I don't know" even though the fact was visible under `GET /api/memory/{userId}`. Retrieval now always pulls the user's tagged fact set via `/api/recall/tags` and, when a query is provided, merges in `proactive_context` results at the front as a relevance boost. Deduplicated by id, trimmed to token budget. If `proactive_context` fails, tag recall still delivers facts.

### Changed
- **`MEMORY_TOKEN_LIMIT` default raised from 1500 → 3000.** The static part of the system prompt is already cached via Anthropic prompt caching, so a larger fact budget costs essentially nothing on the hot path. Users with many memories now get more of them into context by default.

### Added
- **`[recall]` debug log** — when `LOG_LEVEL=debug`, each chat turn logs `userId`, fact count, and approximate token usage. Useful for diagnosing recall issues (e.g. distinguishing "facts weren't retrieved" from "LLM ignored the facts").

## [0.14.0] - 2026-04-11

### Added
- **Auto-detect user language** — server detects the language of the user's message and responds in the same language without any configuration. Works across all LLM providers.
- **OpenRouter attribution headers** — when routing through OpenRouter, requests include `HTTP-Referer` and `X-Title` headers for proper attribution and usage tracking in the OpenRouter dashboard.

### Changed
- **Shodh Memory updated to v0.1.91** — switched to the official `varunshodh/shodh-memory:latest` Docker image (0.1.80 → 0.1.91). Includes SHA-256 content deduplication, improved graph memory, and stability fixes.
- **Official Shodh Docker image** — the custom Shodh Dockerfile is now a thin wrapper around the official image with a migration entrypoint for volume permissions. No more manual binary/library management.

### Fixed
- **Non-root container volume paths** — corrected volume mount paths so the server runs correctly as a non-root user inside Docker.
- **Docker security hardening** — containers run with restricted capabilities, read-only root filesystem where possible, and tightened auth token comparison.

## [0.13.0] - 2026-03-08

### Added
- **Home Layout Index** — server now queries the HA template API with Jinja2 functions (`floors()`, `floor_areas()`, `area_entities()`, etc.) at startup (and every 30 min) and injects a compact floor→room→entity map into every system prompt. The LLM knows which floor and room each device belongs to without tool calls or guessing. Fixes cases where the LLM incorrectly assumed spatial location of devices (e.g. radiators on the wrong floor). Gracefully degrades if template API is unavailable (older HA) or floors/areas aren't configured.
- **Server-side TTS** — `POST /api/tts` endpoint backed by OpenAI TTS API (or any compatible endpoint). Returns `audio/mpeg`. Configured via `TTS_PROVIDER`, `TTS_API_KEY`, `TTS_BASE_URL`, `TTS_MODEL`, `TTS_VOICE`. Returns 501 when disabled.
- **Admin conversations endpoint** — `GET /api/admin/conversations` returns all known users and their conversation summaries in one call. Useful for reviewing stored conversations without screenshots. Auth-protected via existing bearer token middleware.
- **Device Capability Index** — server scans all `light.*` entities at startup and builds a per-entity capability cheat sheet injected into every system prompt. The LLM reads exact color control params (e.g. `rgbw_color`, `color_temp_kelvin`, `xy_color`) directly from the cheat sheet rather than re-discovering them via tool calls on each request. This eliminates repeated `search_entities`/`get_entities` calls for known devices and prevents wrong color params on first attempt.
- **`DEVICE_OVERRIDES` env var** — JSON map of per-entity capability overrides for devices whose HA-reported modes don't match their actual wiring (e.g. Gledopto GL-C-008P wired as RGB-only but firmware always reports `color_temp+xy`). Example: `DEVICE_OVERRIDES={"light.gledopto_gl_c_008p": {"whiteMethod": "rgb_white"}}`. See README for details.

### Fixed
- **LLM tool narration** — LLM was outputting "Let me search...", "I found...", "Done!" text between tool calls which got concatenated into messy responses. Added explicit no-narration rule to both chat and voice prompt variants.
- **WLED RGBW white light** — scanner correctly detects `rgbw`/`rgbww` modes and tells the LLM to use `rgbw_color: [0,0,0,255]` (dedicated W channel) even when `color_temp` is also listed — WLED reports it but ignores it.

### App (home-mind-app)
- **Markdown rendering** — assistant messages now render bold, lists, code blocks, headings etc. via `react-markdown` + `@tailwindcss/typography`. User messages stay as plain text.
- **Persistent login** — app auto-configures on first install without showing the setup screen. Set `VITE_DEFAULT_SERVER_URL` (and optionally `VITE_DEFAULT_API_TOKEN`) in `.env.local` before building. Settings are still saved to `localStorage` after first load, so subsequent installs on the same device skip setup entirely.

---

## [0.12.0] - 2026-02-17

### Added
- **Persistent conversation history** — SQLite-backed conversation storage that survives server restarts. Set `CONVERSATION_STORAGE=sqlite` to enable. Max 20 messages per conversation with automatic trimming. In-memory mode remains the default.
- **Memory cleanup job** — runs every 6 hours, removes low-confidence facts and common LLM extraction artifacts (transient states, too-short facts). Pattern-based filtering in `fact-patterns.ts`.

### Removed
- `wiki-drafts/` directory — wiki is now published on GitHub

## [0.11.2] - 2026-02-15

### Fixed
- **Shodh forget endpoint** — `DELETE /api/forget/{memory_id}?user_id=...` instead of `POST /api/forget` which returned 404. Fixes fact deletion, bulk clear, and fact replacement during extraction. Workaround for [shodh-memory#33](https://github.com/varun29ankuS/shodh-memory/issues/33).

## [0.11.1] - 2026-02-14

### Fixed
- **Proactive context crash** — `/api/proactive_context` returns flat memory objects (no `experience` wrapper) unlike other Shodh endpoints. `toFact()` now handles both response shapes.
- **History token overflow** — `get_history` for sensors with frequent state changes (e.g. temperature over 2 days) could return thousands of entries exceeding the 200K token limit. Now strips attributes and downsamples to 200 entries max.

## [0.11.0] - 2026-02-14

### Improved
- **Fact extraction quality** — rewrote extraction prompt with explicit DO NOT rules and bad examples. LLMs previously stored garbage like transient device states ("light is currently red"), assistant actions, and single-event troubleshooting observations. New prompt includes confidence scoring and "if in doubt, return []" rule.
- **Post-extraction filtering** — code-level safety net rejects facts that are too short (<10 chars), contain transient-state patterns ("currently", "right now", "was just"), or have low confidence (<0.5). Skipped facts logged at debug level with `[filter]` prefix.
- **Batch fact storage** — extracted facts are now stored in a single Shodh batch call (`/api/remember/batch`) instead of N individual calls, reducing latency.
- **Proactive context retrieval** — uses Shodh's graph-based spreading activation (`/api/proactive_context`) instead of plain semantic search, so co-accessed memories activate each other.
- **Tag-based fact recall** — `getFacts()` now uses Shodh's `/api/recall/tags` endpoint (filtering by `home-mind` tag) instead of semantic-searching for the literal string "all memories".

### Added
- `confidence` field (0.0–1.0) on extracted facts
- `addFacts()` batch method on `IMemoryStore` interface
- `rememberBatch()`, `recallByTags()`, `getProactiveContext()` methods on `ShodhMemoryClient`

## [0.10.1] - 2026-02-14

### Fixed
- **Single fact deletion after restart** — `DELETE /api/memory/:userId/facts/:factId` returned 404 after server restart because `deleteFact()` relied on an in-memory map to look up userId. Now userId is passed directly from the route parameter, so deletes work reliably regardless of server restarts. Also fixes fact replacement during extraction (the `replaces` field in extracted facts).

## [0.10.0] - 2026-02-14

### Added
- **Ollama provider support** — run Home Mind with local LLMs, no API key needed
  - Set `LLM_PROVIDER=ollama` and `LLM_MODEL=<model>` (e.g., `llama3.1`, `qwen2.5`)
  - Optional `OLLAMA_BASE_URL` for non-default endpoints
  - Reuses the OpenAI-compatible chat engine (Ollama exposes an OpenAI API)
  - `OLLAMA_BASE_URL` passed through Docker Compose for containerized setups
- This completes multi-LLM provider support: Anthropic, OpenAI, and Ollama (GitHub issue #1)

### Fixed
- **White light on RGBW strips** — use `rgbw_color: [0,0,0,255]` (dedicated W channel) instead of `color_temp_kelvin` which WLED doesn't render correctly
- **White light on RGB-only lights** — use `rgb_color: [255,255,255]` for lights that lack a white channel (e.g., Gledopto GL-C-008P). `color_temp_kelvin` is accepted by HA but doesn't work on RGB-only controllers
- **Enriched light tool descriptions** — `call_service` tool now documents `brightness`, `rgb_color`, `color_temp_kelvin`, `hs_color`, and `rgbw_color` fields with usage guidance, so the LLM picks the right color mode (GitHub issue #13)
- **History timezone mismatch** — bare ISO timestamps from the LLM (no timezone suffix) are now normalized with `Z` before passing to HA, preventing empty history results

## [0.9.0] - 2026-02-09

### Added
- **Custom system prompt** — customize AI personality and behavior
  - Server-level default via `CUSTOM_PROMPT` env var
  - Per-request override via `customPrompt` field in chat API payload
  - HA integration options flow for configuring custom prompt in the UI
  - Request-level prompt takes precedence over server-level default

## [0.8.0] - 2026-02-09

### Added
- **CHANGELOG.md** — version history for users tracking updates
- **Auto-generated SHODH_API_KEY** — deploy script now generates the Shodh API key automatically if not set, removing a manual setup step

### Changed
- `SHODH_API_KEY` removed from required env vars in installation docs — users no longer need to generate it manually
- `.env.example` now ships with `SHODH_API_KEY` commented out

## [0.7.0] - 2026-02-08

### Added
- **Multi-LLM provider support** — use OpenAI as an alternative to Anthropic
  - Set `LLM_PROVIDER=openai` and `OPENAI_API_KEY` to switch providers
  - Optional `OPENAI_BASE_URL` for Azure or local proxy endpoints
- Provider-neutral tool system — HA tools work identically across providers

### Changed
- LLM interfaces extracted (`IChatEngine`, `IFactExtractor`) with per-provider implementations
- Factory pattern (`llm/factory.ts`) selects provider at startup based on `LLM_PROVIDER` env var
- Default model updated from Claude Haiku 3.5 to Claude Haiku 4.5

### Fixed
- Empty env vars (from Docker Compose) now correctly treated as undefined for optional config fields

## [0.6.2] - 2026-02-08

### Changed
- Extracted LLM interfaces in preparation for multi-provider support (Phase 1 refactor, no user-facing changes)

## [0.6.0] - 2026-01-31

### Added
- Public release with installation guide and HACS integration
- Docker Compose deployment with health checks
- Shodh port 3030 exposed for direct TUI access
- Comprehensive test suite
- Troubleshooting documentation

### Changed
- Renamed ha-bridge to home-mind-server
- Consolidated to single architecture with Shodh as the only memory backend (removed SQLite fallback)
- Dynamic version reading from package.json

### Fixed
- Shodh container now uses Ubuntu 24.04 (GLIBC 2.38+ requirement)
- ONNX runtime bundled with Shodh to avoid download failures
- Shodh client retry logic and increased timeouts
- Shodh updated to v0.1.75

## [0.5.0] - 2026-01-30

### Changed
- Architecture consolidation — single path through Shodh Memory, no fallback stores
- Renamed ha-bridge to home-mind-server

## [0.4.0] - 2026-01-26

### Added
- Shodh Memory integration for cognitive memory with semantic search
- Comprehensive memory store tests

## [0.3.2] - 2026-01-21

### Added
- Anthropic prompt caching for faster responses (static system prompt cached via `cache_control: ephemeral`)
- Smart fact replacement — new facts automatically supersede conflicting old ones via `replaces` field

## [0.3.1] - 2026-01-21

### Added
- Conversation history for multi-turn voice interactions (in-memory, max 20 messages per conversation)

## [0.3.0] - 2026-01-18

### Changed
- Project renamed to Home Mind

## [0.2.0] - 2026-01-18

### Added
- Voice assistant working via HA Assist (Wyoming protocol)
- Streaming responses (SSE) for faster perceived response times
- Text Assist with live sensor data

### Fixed
- Voice prompt tuned to match quality of web prompt

## [0.1.0] - 2026-01-16

### Added
- Initial HA Bridge API server and HA custom component
- Home Assistant tool calls (`get_state`, `get_entities`, `search_entities`, `call_service`, `get_history`)
- Memory extraction from conversations (fact categories: baseline, preference, identity, device, pattern, correction)
- Sensor history querying
