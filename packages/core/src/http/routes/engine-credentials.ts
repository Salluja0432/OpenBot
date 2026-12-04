import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CoreContext } from "../../context.js";
import { requireOwner } from "../auth.js";
import { parseOrReject } from "../validation.js";

/** Stored only in CoreContext.vault; never returned by an API response. */
export const GROQ_API_KEY_VAULT_KEY = "groq.apiKey";

const KeyBody = z.object({ key: z.string().trim().min(1).max(500) });

/** Settings > Engines: owner-managed credentials for OpenCode's Groq provider. */
export function registerEngineCredentialRoutes(app: FastifyInstance, ctx: CoreContext): void {
  app.get("/api/engines/groq-key", async (request, reply) => {
    if (!requireOwner(request, reply)) return;
    return { saved: Boolean(await ctx.vault.get(GROQ_API_KEY_VAULT_KEY)) };
  });

  app.put("/api/engines/groq-key", async (request, reply) => {
    if (!requireOwner(request, reply)) return;
    const body = parseOrReject(KeyBody, request.body, reply);
    if (!body) return;
    await ctx.vault.set(GROQ_API_KEY_VAULT_KEY, body.key);
    return { saved: true };
  });

  app.delete("/api/engines/groq-key", async (request, reply) => {
    if (!requireOwner(request, reply)) return;
    await ctx.vault.delete(GROQ_API_KEY_VAULT_KEY);
    return { saved: false };
  });
}
