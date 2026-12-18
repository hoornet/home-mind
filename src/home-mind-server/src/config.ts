import { z } from "zod";

const ConfigSchema = z
  .object({
    // Server
    port: z.coerce.number().default(3100),
    logLevel: z.enum(["debug", "info", "warn", "error"]).default("info"),

    // LLM
    llmProvider: z.enum(["anthropic", "openai", "ollama"]).default("anthropic"),
    llmModel: z.string().default("claude-haiku-4-5-20251001"),
    anthropicApiKey: z.string().optional(),
    // OpenAI-compatible `reasoning_effort`. Thinking models (Gemini 3, GPT-5)
    // count it against the output cap, so voice turns want it low.
    reasoningEffort: z.enum(["none", "minimal", "low", "medium", "high"]).optional(),
    openaiApiKey: z.string().optional(),
    openaiBaseUrl: z.string().url().optional(),

    // OpenAI fact-extractor tuning (applies only to OpenAIFactExtractor — chat
    // returns free-form text and ignores these). Some OpenAI-compatible
    // providers (notably qwen3.6:27b via Ollama) emit empty content unless
    // JSON mode is requested; some local models need a larger output budget.
    openaiResponseFormat: z.enum(["json_object"]).optional(),
    openaiMaxTokens: z.coerce.number().int().positive().optional(),

    // Ollama
    ollamaBaseUrl: z.string().url().optional(),

    // Home Assistant
    haUrl: z.string().url("HA_URL must be a valid URL"),
    haToken: z.string().min(1, "HA_TOKEN is required"),
    haSkipTlsVerify: z
      .string()
      .transform((v) => v === "true")
      // zod 4 returns a .default() value as-is, skipping the transform, so the
      // string "false" would come out truthy. .prefault() still transforms it.
      .prefault("false"),

    // Memory - Shodh (required)
    shodhUrl: z.string().url("SHODH_URL is required"),
    shodhApiKey: z.string().min(1, "SHODH_API_KEY is required"),
    // Shodh serves this server only (set by the add-on). See ShodhConfig.
    shodhDedicated: z
      .string()
      .optional()
      .transform((v) => v === "true"),

    // Memory settings
    memoryTokenLimit: z.coerce.number().default(3000),
    memoryCleanupIntervalHours: z.coerce.number().min(0).default(6),

    // Conversation history
    conversationStorage: z.enum(["memory", "sqlite"]).default("memory"),
    conversationDbPath: z.string().default("/data/conversations.db"),

    // Said when the model runs tools but writes no answer (Gemini does this).
    actionDoneReply: z.string().default("Done."),

    // Custom prompt
    customPrompt: z.string().optional(),

    // Ceiling on one written reply, in tokens. Unset means the engine's own
    // default (WRITTEN_OUTPUT_CAP). Spoken replies keep their short cap.
    maxOutputTokens: z.coerce.number().int().min(1).optional(),

    // Per-entity device capability overrides (JSON, for devices with incorrect HA-reported modes)
    deviceOverrides: z.string().optional(),

    // Comma-separated entity domains to keep in the home layout, which ships
    // in every system prompt. "all" keeps everything (the previous behaviour).
    layoutDomains: z.string().optional(),

    // Build the layout from the entities exposed to Assist instead of guessing
    // by domain. Needs the websocket API; falls back to layoutDomains.
    layoutFromExposed: z
      .string()
      .transform((v) => v !== "false")
      .prefault("true"),

    // Bound the tools to the entities exposed to Assist, the way Home
    // Assistant's own agent does. "false" lets them reach the whole house.
    toolsFromExposed: z
      .string()
      .transform((v) => v !== "false")
      .prefault("true"),

    // API access
    apiToken: z.string().optional(), // Bearer token for API auth, set by the user: enforced from the start
    // Generated token (add-on, deploy.sh): enforced from the first request that carries it
    apiTokenAuto: z.string().optional(),
    apiTokenStatePath: z.string().default("/data/.api_token_confirmed"),
  })
  .superRefine((data, ctx) => {
    if (data.llmProvider === "anthropic" && !data.anthropicApiKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ANTHROPIC_API_KEY is required when LLM_PROVIDER is anthropic",
        path: ["anthropicApiKey"],
      });
    }
    if (data.llmProvider === "openai" && !data.openaiApiKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "OPENAI_API_KEY is required when LLM_PROVIDER is openai",
        path: ["openaiApiKey"],
      });
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  // Treat empty strings as undefined for optional fields
  const emptyToUndefined = (v: string | undefined) =>
    v === "" ? undefined : v;

  const result = ConfigSchema.safeParse({
    port: process.env.PORT,
    logLevel: emptyToUndefined(process.env.LOG_LEVEL),
    llmProvider: emptyToUndefined(process.env.LLM_PROVIDER),
    llmModel: emptyToUndefined(process.env.LLM_MODEL),
    anthropicApiKey: emptyToUndefined(process.env.ANTHROPIC_API_KEY),
    reasoningEffort: emptyToUndefined(process.env.REASONING_EFFORT),
    openaiApiKey: emptyToUndefined(process.env.OPENAI_API_KEY),
    openaiBaseUrl: emptyToUndefined(process.env.OPENAI_BASE_URL),
    openaiResponseFormat: emptyToUndefined(process.env.OPENAI_RESPONSE_FORMAT),
    openaiMaxTokens: emptyToUndefined(process.env.OPENAI_MAX_TOKENS),
    ollamaBaseUrl: emptyToUndefined(process.env.OLLAMA_BASE_URL),
    haUrl: process.env.HA_URL,
    haToken: process.env.HA_TOKEN,
    haSkipTlsVerify: process.env.HA_SKIP_TLS_VERIFY,
    shodhUrl: process.env.SHODH_URL,
    shodhApiKey: process.env.SHODH_API_KEY,
    shodhDedicated: process.env.SHODH_DEDICATED,
    memoryTokenLimit: process.env.MEMORY_TOKEN_LIMIT,
    memoryCleanupIntervalHours: emptyToUndefined(process.env.MEMORY_CLEANUP_INTERVAL_HOURS),
    conversationStorage: emptyToUndefined(process.env.CONVERSATION_STORAGE),
    conversationDbPath: emptyToUndefined(process.env.CONVERSATION_DB_PATH),
    customPrompt: emptyToUndefined(process.env.CUSTOM_PROMPT),
    actionDoneReply: emptyToUndefined(process.env.ACTION_DONE_REPLY),
    maxOutputTokens: emptyToUndefined(process.env.MAX_OUTPUT_TOKENS),
    deviceOverrides: emptyToUndefined(process.env.DEVICE_OVERRIDES),
    layoutDomains: emptyToUndefined(process.env.LAYOUT_DOMAINS),
    layoutFromExposed: emptyToUndefined(process.env.LAYOUT_FROM_EXPOSED),
    toolsFromExposed: emptyToUndefined(process.env.TOOLS_FROM_EXPOSED),
    apiToken: emptyToUndefined(process.env.API_TOKEN?.trim()),
    apiTokenAuto: emptyToUndefined(process.env.API_TOKEN_AUTO?.trim()),
    apiTokenStatePath: emptyToUndefined(process.env.API_TOKEN_STATE_PATH),
  });

  if (!result.success) {
    console.error("Configuration errors:");
    for (const error of result.error.issues) {
      console.error(`  - ${error.path.join(".")}: ${error.message}`);
    }
    process.exit(1);
  }

  return result.data;
}
