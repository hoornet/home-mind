import Anthropic from "@anthropic-ai/sdk";
import type { ExtractedFact, Fact } from "./types.js";
import type { IFactExtractor } from "../llm/interface.js";
import { loggableError, SDK_LOG_LEVEL } from "../llm/provider-error.js";
import { EXTRACTION_OUTPUT_CAP, EXTRACTION_PROMPT, VALID_CATEGORIES } from "./extraction-prompt.js";

export class FactExtractor implements IFactExtractor {
  private client: Anthropic;
  private model: string;

  constructor(apiKey: string, model: string = "claude-haiku-5-5") {
    this.client = new Anthropic({ apiKey, logLevel: SDK_LOG_LEVEL });
    this.model = model;
  }

  async extract(
    userMessage: string,
    assistantResponse: string,
    existingFacts: Fact[] = []
  ): Promise<ExtractedFact[]> {
    try {
      // Build existing facts section for the prompt
      let existingFactsSection = "";
      if (existingFacts.length > 0) {
        const factsJson = existingFacts.map((f) => ({
          id: f.id,
          content: f.content,
          category: f.category,
        }));
        existingFactsSection = `Existing facts (check if new facts should replace any of these):
${JSON.stringify(factsJson, null, 2)}`;
      } else {
        existingFactsSection = "No existing facts stored yet.";
      }

      const prompt = EXTRACTION_PROMPT.replace(
        "{existing_facts_section}",
        existingFactsSection
      )
        .replace("{user_message}", userMessage)
        .replace("{assistant_response}", assistantResponse);

      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: EXTRACTION_OUTPUT_CAP,
        messages: [{ role: "user", content: prompt }],
      });

      if (response.stop_reason === "max_tokens") {
        console.warn(`[memory] Fact extraction ran out of room (${EXTRACTION_OUTPUT_CAP} tokens), facts may be lost`);
      }

      // Read every text block, not content[0]: models that think by default
      // (Haiku 5.5, Opus 5.5) put a thinking block first.
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");

      // Strip markdown code fences if present (LLMs sometimes wrap JSON in ```json ... ```)
      const cleaned = text.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();

      // Parse JSON response
      let facts: unknown;
      try {
        facts = JSON.parse(cleaned);
      } catch {
        // The error itself quotes the answer, and with it what the user said.
        console.warn(`Fact extractor: the answer is not valid JSON (${cleaned.length} characters)`);
        return [];
      }

      if (!Array.isArray(facts)) {
        return [];
      }

      // Validate structure
      return facts
        .filter(
          (f: any) =>
            typeof f.content === "string" &&
            typeof f.category === "string" &&
            (VALID_CATEGORIES as readonly string[]).includes(f.category)
        )
        .map((f: any) => ({
          content: f.content,
          category: f.category,
          confidence: typeof f.confidence === "number" ? f.confidence : undefined,
          replaces: Array.isArray(f.replaces) ? f.replaces : [],
        }));
    } catch (error) {
      // Log but don't fail - extraction is best-effort
      console.error("Fact extraction failed:", loggableError(error));
      return [];
    }
  }
}
