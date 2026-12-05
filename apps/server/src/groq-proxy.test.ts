import { afterEach, describe, expect, it, vi } from "vitest";
import { createGroqCredentialProxy, type GroqCredentialProxy } from "./groq-proxy.js";

let proxy: GroqCredentialProxy | undefined;

afterEach(async () => {
  await proxy?.close();
  proxy = undefined;
});

describe("Groq credential proxy", () => {
  it("replaces a synthetic session token with the vault key at the fixed upstream", async () => {
    const syntheticKey = "gsk_synthetic_vault_key_never_forwarded_to_agent";
    let upstreamUrl = "";
    let upstreamAuthorization = "";
    let upstreamBody = "";
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      upstreamUrl = String(url);
      upstreamAuthorization = new Headers(init?.headers).get("authorization") ?? "";
      upstreamBody = String(init?.body ?? "");
      return new Response('{"id":"synthetic-response"}', {
        status: 200,
        headers: { "content-type": "application/json", "x-request-id": "req_synthetic" },
      });
    }) as typeof fetch;
    proxy = createGroqCredentialProxy({ getApiKey: async () => syntheticKey, fetch: fetcher });
    const session = await proxy.createSession();
    expect(session).toBeDefined();
    expect(session!.apiKey).not.toBe(syntheticKey);
    expect(session!.apiKey).toMatch(/^[a-f0-9]{64}$/);
    expect(session!.baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/openai\/v1$/);
    expect(JSON.stringify(session)).not.toContain(syntheticKey);

    const response = await fetch(session!.baseURL + "/chat/completions?stream=false", {
      method: "POST",
      headers: {
        authorization: "Bearer " + session!.apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages: [{ role: "user", content: "synthetic test" }],
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "synthetic-response" });
    expect(upstreamUrl).toBe("https://api.groq.com/openai/v1/chat/completions?stream=false");
    expect(upstreamAuthorization).toBe("Bearer " + syntheticKey);
    expect(upstreamBody).toContain("openai/gpt-oss-120b");
    expect(fetcher).toHaveBeenCalledOnce();
    await session!.dispose();
  });

  it("rejects unknown or revoked session tokens without calling the upstream", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch;
    proxy = createGroqCredentialProxy({
      getApiKey: async () => "gsk_synthetic_key_for_test_only",
      fetch: fetcher,
    });
    const session = await proxy.createSession();
    const invalid = await fetch(session!.baseURL + "/models", {
      headers: { authorization: "Bearer not-a-session-token" },
    });
    expect(invalid.status).toBe(401);
    await session!.dispose();
    const revoked = await fetch(session!.baseURL + "/models", {
      headers: { authorization: "Bearer " + session!.apiKey },
    });
    expect(revoked.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects paths and methods outside the exact route allowlist", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch;
    proxy = createGroqCredentialProxy({
      getApiKey: async () => "gsk_synthetic_key_for_test_only",
      fetch: fetcher,
    });
    const session = await proxy.createSession();
    const arbitrary = await fetch(session!.baseURL + "/admin", {
      headers: { authorization: "Bearer " + session!.apiKey },
    });
    expect(arbitrary.status).toBe(404);
    const wrongMethod = await fetch(session!.baseURL + "/models", {
      method: "POST",
      headers: { authorization: "Bearer " + session!.apiKey },
    });
    expect(wrongMethod.status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
    await session!.dispose();
  });

  it("reads the current vault credential per request and refuses after it disappears", async () => {
    let key: string | undefined = "gsk_synthetic_key_for_test_only";
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch;
    proxy = createGroqCredentialProxy({ getApiKey: async () => key, fetch: fetcher });
    const session = await proxy.createSession();
    key = undefined;
    const unavailable = await fetch(session!.baseURL + "/models", {
      headers: { authorization: "Bearer " + session!.apiKey },
    });
    expect(unavailable.status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
    await session!.dispose();
  });

  it("does not create a session without a saved key", async () => {
    proxy = createGroqCredentialProxy({ getApiKey: async () => undefined });
    await expect(proxy.createSession()).resolves.toBeUndefined();
  });
});
