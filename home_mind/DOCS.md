# Home Mind

AI assistant with cognitive memory for Home Assistant. This add-on runs the two
back-end services — the Home Mind API server and the Shodh Memory store — in a
single container, so you do not need a separate Docker host.

The conversation agent itself is a custom integration installed through HACS.
The add-on replaces only the `docker compose` half of the standard install.

## Installation

1. Add this repository to Home Assistant:
   **Settings → Add-ons → Add-on store → ⋮ → Repositories**, then paste
   `https://github.com/hoornet/home-mind`.
2. Install the **Home Mind** add-on. The first build takes several minutes —
   the server is compiled from source on your machine.
3. Open the **Configuration** tab, pick your LLM provider and paste its API key.
4. Start the add-on and watch the **Log** tab until you see
   `Home Mind Server Started`.
5. Install the Home Mind integration through HACS and point it at this add-on
   (see below).

### Connecting the integration

In HACS, add `https://github.com/hoornet/home-mind-hacs` as a custom repository
of type *Integration*, install **Home Mind**, restart Home Assistant, then add
the integration under **Settings → Devices & services**.

It asks for an **API URL**. The default `http://localhost:3100` does **not**
work, because Home Assistant and the add-on are separate containers. Use the
add-on's hostname instead, which is shown on the add-on page under *Hostname*:

```
http://<hostname>:3100
```

The IP address of your Home Assistant machine works too, for example
`http://192.168.1.100:3100`.

Finally set Home Mind as the conversation agent under
**Settings → Voice assistants**.

## Configuration

### LLM provider

| Option | Description |
|---|---|
| `llm_provider` | `anthropic` (Claude), `openai`, or `ollama` for local inference. |
| `llm_model` | Model name. Leave empty for the default, `claude-haiku-5-5`. Ollama needs an explicit model. |
| `anthropic_api_key` | Required for `anthropic`. From [console.anthropic.com](https://console.anthropic.com/). |
| `openai_api_key` | Required for `openai`. |
| `openai_base_url` | Override for OpenAI-compatible endpoints. |
| `openai_max_tokens` | Room for picking out facts to remember with `openai` or `ollama`, in tokens. Default 4096. |
| `reasoning_effort` | `none`, `minimal`, `low`, `medium` or `high`, sent as `reasoning_effort` on OpenAI-compatible calls. Leave empty to not send it. Newer OpenAI models such as `gpt-6-luna` refuse tools on this API unless it is `none`; Gemini works best with `low`. A model that rejects the setting gets it no more. |
| `ollama_base_url` | Required for `ollama`, e.g. `http://192.168.1.10:11434/v1`. |

### Behaviour

| Option | Default | Description |
|---|---|---|
| `custom_prompt` | — | Extra system prompt. Gives the assistant a name and personality. |
| `action_done_reply` | `Done.` | What the assistant says when it has carried out an action but the model added no words of its own, which some OpenAI-compatible models such as Gemini often do. Set it in the language you speak to it, e.g. `Hotovo.` or `Erledigt.`. Used with the `openai` and `ollama` providers. |
| `max_output_tokens` | — | How much room one answer gets, in tokens. Leave it empty and Home Mind chooses. Raise it if long answers stop before they finish, which is most likely when you ask about several sensors at once or over a long period. Spoken answers stay short whatever you set here. |
| `device_overrides` | — | JSON of per-entity light capability overrides, e.g. `{"light.kitchen": {"whiteMethod": "rgb_white"}}`. Use when a light reports the wrong colour modes. |
| `layout_from_exposed` | on | Build the home layout from the entities exposed to Assist (Settings, Voice assistants, Expose). Off filters by device type instead. |
| `tools_from_exposed` | on | The assistant can read and control only the entities exposed to Assist, like Home Assistant's own agent; if nothing is exposed, it reaches nothing. Turn off to let it reach every entity in the house. Either way it sticks to everyday device control: it never restarts Home Assistant, the host or add-ons, runs shell or REST commands or MQTT, or uses other integrations' own services; put those in an exposed script if you want it to run them. Its notifications carry a title and a message with simple display options, and no links to tap, buttons, pictures or files (a web address in the text is always written out in full), and it doesn't see access tokens or GPS coordinates when it looks at your devices. |
| `memory_token_limit` | `3000` | Maximum tokens of recalled memory injected into a prompt. |
| `memory_cleanup_interval_hours` | `6` | How often conversations with no new message for a day are removed. `0` turns this off, and 596 is the most. Remembered facts are never removed by this. |
| `conversation_storage` | `sqlite` | `sqlite` keeps conversation history across restarts in `/data`, `memory` forgets it. |
| `log_level` | `info` | `debug` also raises the Shodh Memory log level. |

### API access

| Option | Description |
|---|---|
| `api_token` | Bearer token required on `/api` requests from the start. Leave it empty and the add-on creates a token itself and hands it to the Home Mind integration (0.11.0 or later) through discovery; the API requires that token from the first request that uses it, and until then Home Assistant shows a notification. If you added the integration by hand, set your own token here and enter it there. Set your own token too if anything else talks to the add-on directly, such as your own scripts: you can't see the generated one, and the add-on hands yours to the integration by itself. |

### Advanced: a different Home Assistant

By default the add-on talks to the Home Assistant it runs on, through the
Supervisor proxy. It authenticates with the add-on's own token, so **no
long-lived access token is needed**.

Set `ha_url` and `ha_token` only to control a *different* Home Assistant.
`ha_skip_tls_verify` allows self-signed certificates on that instance.

## Data and ports

Everything persistent lives in the add-on's `/data` volume and is covered by
Home Assistant backups:

- `/data/shodh` — the memory store
- `/data/conversations.db` — conversation history when `conversation_storage` is `sqlite`
- `/data/shodh_api_key` — generated on first start, never leaves the container

Port `3100` is published so the integration, and anything else you point at the
server, can reach the API.
Shodh Memory listens on loopback inside the container only and is not exposed.

Everyone who writes to Home Mind in the app has a memory of their own, and all
voice satellites share one. Anyone who can talk to a satellite can hear what that
one remembers, teach it something new or ask it to forget something.

That is why Home Mind doesn't save door, alarm or Wi-Fi codes, PINs or passwords
to its memory, also when you ask it to, and doesn't use the ones that versions
before 0.22.11 saved. To remove the old ones, say "forget the saved codes", in the
app or at a satellite, wherever you told it. It says how many there are, without
reading them out, and forgets them all together once you agree to that. It
recognises codes by how they are said, so if one ever slips through, ask Home
Mind what it remembers and have it forget it. The other way round, a few memories
with a number in them may be taken for a code and go with the rest; please tell
it those again in other words. Error codes are remembered as usual.

## Migrating from Docker Compose

The add-on does not import an existing `shodh_data` volume. To keep your
memories, copy the contents of the old volume into `/data/shodh` (for example
over SSH with the *Advanced SSH & Web Terminal* add-on) while the add-on is
stopped, then start it.

Settings map to options one-to-one: every `.env` variable has an option with
the same name in lower case, except `HA_URL`/`HA_TOKEN`, which are no longer
needed, and `SHODH_URL`/`SHODH_API_KEY`, which the add-on manages itself.

## Troubleshooting

**The add-on stops right after starting.** Check the log. A missing API key for
the selected provider, or an unreachable Ollama URL, halts the add-on on
purpose rather than restarting in a loop.

**`Shodh Memory did not start within 120 seconds`.** Shodh loads ONNX models at
startup; on a slow disk the first start can be long. The lines above this
message are Shodh's own output and say what actually failed.

**The integration cannot connect.** `localhost` is the usual cause — Home
Assistant and the add-on are different containers. Use the add-on's hostname or
your machine's IP.

**Generic answers with no Home Assistant data.** Look for
`Topology scanner: home layout loaded` in the log. If it says `unavailable`,
the Supervisor proxy call failed; the lines above it carry the error.

## Support

Issues and questions: <https://github.com/hoornet/home-mind/issues>
