import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../server.js";
import { createTestContext, type TestContext } from "../../test-helpers.js";
import { GROQ_API_KEY_VAULT_KEY } from "./engine-credentials.js";

let testContext: TestContext | undefined;
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  await testContext?.cleanup();
  app = undefined;
  testContext = undefined;
});

async function setup() {
  testContext = await createTestContext();
  app = await buildServer(testContext.ctx, { wireRemote: false });
  return { app, ctx: testContext.ctx };
}

describe("Groq engine credentials", () => {
  it("stores the key in the vault, reports only its presence, and removes it", async () => {
    const { app, ctx } = await setup();
    const key = "gsk_synthetic_test_key_never_sent_to_groq";

    expect((await app.inject({ method: "GET", url: "/api/engines/groq-key" })).json()).toEqual({
      saved: false,
    });

    const saved = await app.inject({
      method: "PUT",
      url: "/api/engines/groq-key",
      payload: { key: `  ${key}  ` },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ saved: true });
    expect(saved.body).not.toContain(key);
    expect(await ctx.vault.get(GROQ_API_KEY_VAULT_KEY)).toBe(key);

    const status = await app.inject({ method: "GET", url: "/api/engines/groq-key" });
    expect(status.json()).toEqual({ saved: true });
    expect(status.body).not.toContain(key);

    const removed = await app.inject({ method: "DELETE", url: "/api/engines/groq-key" });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ saved: false });
    expect(await ctx.vault.get(GROQ_API_KEY_VAULT_KEY)).toBeUndefined();
  });

  it("rejects empty and overlong keys without changing the vault", async () => {
    const { app, ctx } = await setup();
    for (const key of ["", "   ", "x".repeat(501)]) {
      const res = await app.inject({
        method: "PUT",
        url: "/api/engines/groq-key",
        payload: { key },
      });
      expect(res.statusCode).toBe(400);
    }
    expect(await ctx.vault.get(GROQ_API_KEY_VAULT_KEY)).toBeUndefined();
  });

  it("requires the local owner and rejects cross-site writes", async () => {
    const { app, ctx } = await setup();
    const key = "gsk_synthetic_test_key_never_sent_to_groq";
    const remote = { remoteAddress: "192.168.1.50" };

    expect(
      (await app.inject({ method: "GET", url: "/api/engines/groq-key", ...remote })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/api/engines/groq-key",
          payload: { key },
          ...remote,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "DELETE", url: "/api/engines/groq-key", ...remote })).statusCode,
    ).toBe(401);

    const foreign = await app.inject({
      method: "PUT",
      url: "/api/engines/groq-key",
      headers: { origin: "https://evil.example", host: "127.0.0.1:4577" },
      payload: { key },
    });
    expect(foreign.statusCode).toBe(403);
    expect(await ctx.vault.get(GROQ_API_KEY_VAULT_KEY)).toBeUndefined();
  });
});
