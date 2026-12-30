import { Router, Request, Response } from "express";
import { z } from "zod";
import type { IChatEngine } from "../llm/interface.js";
import { givesSecret } from "../llm/log-input.js";
import { loggableError, providerStatus, publicErrorMessage } from "../llm/provider-error.js";
import type { IMemoryStore } from "../memory/interface.js";
import type { IConversationStore } from "../memory/types.js";

// Request validation schemas
export const ChatRequestSchema = z.object({
  message: z.string().min(1, "Message is required"),
  // JSON callers send an explicit null for "no value" at least as often as
  // they omit the key — HA's conversation.process without a conversation_id
  // arrives as `"conversationId": null`. `.optional()`/`.default()` only
  // cover ABSENT, so both fields accept null and normalize it here.
  userId: z
    .string()
    .nullish()
    .transform((v) => v ?? "default"),
  conversationId: z
    .string()
    .nullish()
    .transform((v) => v ?? undefined),
  isVoice: z.boolean().default(false),
  customPrompt: z.string().optional(),
});

const AddFactSchema = z.object({
  content: z.string().min(1, "Fact content is required"),
  category: z.enum([
    "baseline",
    "preference",
    "identity",
    "device",
    "pattern",
    "correction",
  ]),
});

/**
 * Remembers the last persona we announced, so the log line appears once and
 * again only when it changes — not on every message.
 */
let lastPersonaSignature = "";

/**
 * Say out loud which persona a request will actually run with, and where it
 * came from.
 *
 * TWO custom-prompt settings exist and only one wins: a client (the Home
 * Assistant integration) can send `customPrompt` per request, and that
 * overrides the server-level CUSTOM_PROMPT. Someone who fills in one while the
 * other silently overrides it gets no signal at all, and the effective prompt
 * is otherwise invisible from outside the process — which is exactly how a
 * persona that "does nothing" turns into days of guessing.
 *
 * Exported for testing.
 */
export function describePersonaSource(
  requestPrompt?: string,
  serverDefault?: string
): string {
  const fromRequest = Boolean(requestPrompt?.trim());
  const fromServer = Boolean(serverDefault?.trim());
  const text = (fromRequest ? requestPrompt : fromServer ? serverDefault : "") ?? "";
  const flat = text.replace(/\s+/g, " ").trim();
  const preview = flat ? `: "${flat.slice(0, 60)}${flat.length > 60 ? "\u2026" : ""}"` : "";

  if (fromRequest && fromServer) {
    return `custom prompt from the client/integration${preview} \u2014 NOTE: the server's CUSTOM_PROMPT is also set and is being overridden by this one`;
  }
  if (fromRequest) return `custom prompt from the client/integration${preview}`;
  if (fromServer) return `custom prompt from the server configuration (CUSTOM_PROMPT)${preview}`;
  return "built-in default identity (no custom prompt set anywhere)";
}

function logPersonaSource(requestPrompt?: string, serverDefault?: string): void {
  const signature = describePersonaSource(requestPrompt, serverDefault);
  if (signature === lastPersonaSignature) return;
  lastPersonaSignature = signature;
  console.log(`[persona] ${signature}`);
}

export function createRouter(
  llm: IChatEngine,
  memory: IMemoryStore,
  memoryBackend: "sqlite" | "shodh" = "sqlite",
  version: string = "0.0.0",
  defaultCustomPrompt?: string,
  conversations?: IConversationStore
): Router {
  const router = Router();

  /**
   * POST /api/chat
   * Main chat endpoint - send a message, get an AI response.
   * Uses streaming internally for faster processing, returns complete response.
   */
  router.post("/chat", async (req: Request, res: Response) => {
    try {
      const parsed = ChatRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid request",
          details: parsed.error.issues,
        });
        return;
      }

      // Use streaming internally (no callback = just faster processing)
      logPersonaSource(parsed.data.customPrompt, defaultCustomPrompt);

      const response = await llm.chat({
        ...parsed.data,
        customPrompt: parsed.data.customPrompt ?? defaultCustomPrompt,
      });
      res.json(response);
    } catch (error) {
      console.error("Chat error:", loggableError(error));
      if (providerStatus(error) === 402) {
        res.status(402).json({ error: "usage_limit_reached" });
        return;
      }
      const message = publicErrorMessage(error);
      res.status(500).json({ error: message });
    }
  });

  /**
   * POST /api/chat/stream
   * Streaming chat endpoint using Server-Sent Events (SSE).
   * Sends text chunks as they arrive, then final response.
   */
  router.post("/chat/stream", async (req: Request, res: Response) => {
    try {
      const parsed = ChatRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid request",
          details: parsed.error.issues,
        });
        return;
      }

      // Set up SSE headers
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      // Stream chunks to client
      logPersonaSource(parsed.data.customPrompt, defaultCustomPrompt);

      const response = await llm.chat({
        ...parsed.data,
        customPrompt: parsed.data.customPrompt ?? defaultCustomPrompt,
      }, (chunk: string) => {
        res.write(`event: chunk\ndata: ${JSON.stringify({ text: chunk })}\n\n`);
      });

      // Send final complete response
      res.write(`event: done\ndata: ${JSON.stringify(response)}\n\n`);
      res.end();
    } catch (error) {
      console.error("Chat stream error:", loggableError(error));
      if (providerStatus(error) === 402) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: "usage_limit_reached" })}\n\n`);
        res.end();
        return;
      }
      const message = publicErrorMessage(error);
      res.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  });

  /**
   * GET /api/memory/:userId
   * Get all facts stored for a user
   */
  router.get("/memory/:userId", async (req: Request, res: Response) => {
    try {
      const userId = req.params.userId as string;
      const facts = await memory.getFacts(userId);
      res.json({
        userId,
        factCount: facts.length,
        facts,
      });
    } catch (error) {
      console.error("Memory fetch error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * POST /api/memory/:userId/facts
   * Manually add a fact for a user
   */
  router.post("/memory/:userId/facts", async (req: Request, res: Response) => {
    try {
      const userId = req.params.userId as string;
      const parsed = AddFactSchema.safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid request",
          details: parsed.error.issues,
        });
        return;
      }

      const { content, category } = parsed.data;
      // The model would never get to see it, and nobody else should find it here.
      if (givesSecret(content)) {
        res.status(422).json({ error: "Codes, PINs and passwords are not stored" });
        return;
      }
      const id = await memory.addFactIfNew(userId, content, category);

      if (id) {
        res.status(201).json({ id, message: "Fact added" });
      } else {
        res.status(200).json({ message: "Fact already exists" });
      }
    } catch (error) {
      console.error("Add fact error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * DELETE /api/memory/:userId
   * Clear all facts for a user
   */
  router.delete("/memory/:userId", async (req: Request, res: Response) => {
    try {
      const userId = req.params.userId as string;
      const deleted = await memory.clearUserFacts(userId);
      res.json({
        message: `Cleared ${deleted} facts for user ${userId}`,
        deleted,
      });
    } catch (error) {
      console.error("Clear memory error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * DELETE /api/memory/:userId/facts/:factId
   * Delete a specific fact
   */
  router.delete(
    "/memory/:userId/facts/:factId",
    async (req: Request, res: Response) => {
      try {
        const userId = req.params.userId as string;
        const factId = req.params.factId as string;
        const deleted = await memory.deleteFact(userId, factId);

        if (deleted) {
          res.json({ message: "Fact deleted" });
        } else {
          res.status(404).json({ error: "Fact not found" });
        }
      } catch (error) {
        console.error("Delete fact error:", error);
        const message = error instanceof Error ? error.message : "Unknown error";
        res.status(500).json({ error: message });
      }
    }
  );

  /**
   * GET /api/admin/conversations
   * Admin endpoint: lists all known users and their conversation summaries.
   */
  router.get("/admin/conversations", async (_req: Request, res: Response) => {
    if (!conversations) {
      res.status(501).json({ error: "Conversation store not available" });
      return;
    }

    try {
      const users = conversations.getKnownUsers();
      const result = await Promise.all(
        users.map(async (userId) => ({
          userId,
          conversations: await conversations!.listConversations(userId),
        }))
      );
      res.json(result);
    } catch (error) {
      console.error("Admin conversations error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * GET /api/conversations/:userId
   * List all conversations for a user
   */
  router.get("/conversations/:userId", async (req: Request, res: Response) => {
    if (!conversations) {
      res.status(501).json({ error: "Conversation store not available" });
      return;
    }

    try {
      const userId = req.params.userId as string;
      const list = await conversations.listConversations(userId);
      res.json(list);
    } catch (error) {
      console.error("List conversations error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * GET /api/conversations/:userId/:conversationId
   * Get full conversation history
   */
  router.get("/conversations/:userId/:conversationId", async (req: Request, res: Response) => {
    if (!conversations) {
      res.status(501).json({ error: "Conversation store not available" });
      return;
    }

    try {
      const conversationId = req.params.conversationId as string;
      const messages = await conversations.getConversationHistory(conversationId, 20);
      res.json({ conversationId, messages });
    } catch (error) {
      console.error("Get conversation error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * DELETE /api/conversations/:userId/:conversationId
   * Delete a conversation
   */
  router.delete("/conversations/:userId/:conversationId", async (req: Request, res: Response) => {
    if (!conversations) {
      res.status(501).json({ error: "Conversation store not available" });
      return;
    }

    try {
      const conversationId = req.params.conversationId as string;
      const deleted = await conversations.deleteConversation(conversationId);

      if (deleted > 0) {
        res.json({ message: `Deleted ${deleted} messages`, deleted });
      } else {
        res.status(404).json({ error: "Conversation not found" });
      }
    } catch (error) {
      console.error("Delete conversation error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    }
  });

  /**
   * GET /api/health
   * Health check endpoint
   */
  router.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      version,
      memoryBackend,
    });
  });

  return router;
}
