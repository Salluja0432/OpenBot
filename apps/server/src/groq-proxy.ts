import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";

const HOST = "127.0.0.1";
const LOCAL_ORIGIN = "http://" + HOST;
const UPSTREAM = "https://api.groq.com";
const MAX_BODY_BYTES = 32 * 1024 * 1024;
const ALLOWED_ROUTES = new Set([
  "GET /openai/v1/models",
  "POST /openai/v1/chat/completions",
  "POST /openai/v1/responses",
]);

export interface GroqProxySession {
  /** Random token accepted only by this process's fixed-destination Groq proxy. */
  apiKey: string;
  baseURL: string;
  dispose(): Promise<void>;
}

export interface GroqCredentialProxy {
  createSession(): Promise<GroqProxySession | undefined>;
  close(): Promise<void>;
}

/** A narrow loopback reverse proxy. The real key never enters the agent process. */
export function createGroqCredentialProxy(options: {
  getApiKey: () => Promise<string | undefined>;
  fetch?: typeof fetch;
}): GroqCredentialProxy {
  const fetcher = options.fetch ?? fetch;
  const sessions = new Set<string>();
  let pendingSessions = 0;
  let server: Server | undefined;
  let port: number | undefined;
  let starting: Promise<number> | undefined;

  async function listen(): Promise<number> {
    if (port !== undefined) return port;
    if (starting) return starting;
    const instance = createServer((request, response) => {
      void handle(request, response);
    });
    server = instance;
    starting = new Promise<number>((resolve, reject) => {
      const fail = (error: Error) => {
        instance.off("listening", ready);
        reject(error);
      };
      const ready = () => {
        instance.off("error", fail);
        const address = instance.address();
        if (!address || typeof address === "string") {
          reject(new Error("Groq proxy did not bind to a TCP port"));
          return;
        }
        port = address.port;
        instance.unref();
        resolve(address.port);
      };
      instance.once("error", fail);
      instance.once("listening", ready);
      instance.listen(0, HOST);
    }).catch((error) => {
      if (server === instance) server = undefined;
      starting = undefined;
      throw error;
    });
    return starting;
  }

  async function stopWhenIdle(): Promise<void> {
    if (sessions.size > 0 || pendingSessions > 0 || !server) return;
    const current = server;
    server = undefined;
    port = undefined;
    starting = undefined;
    await new Promise<void>((resolve) => current.close(() => resolve()));
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const rawUrl = request.url ?? "/";
    if (!rawUrl.startsWith("/")) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const url = new URL(rawUrl, LOCAL_ORIGIN);
    if (url.origin !== LOCAL_ORIGIN) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const route = String(request.method ?? "GET") + " " + url.pathname;
    if (!ALLOWED_ROUTES.has(route)) {
      const pathIsKnown = [...ALLOWED_ROUTES].some((entry) => entry.endsWith(" " + url.pathname));
      sendJson(response, pathIsKnown ? 405 : 404, {
        error: pathIsKnown ? "method_not_allowed" : "not_found",
      });
      return;
    }

    const authorization = request.headers.authorization ?? "";
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    if (!match || !sessions.has(tokenHash(match[1]!))) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }

    let apiKey: string | undefined;
    try {
      apiKey = await options.getApiKey();
    } catch {
      sendJson(response, 503, { error: "credential_unavailable" });
      return;
    }
    if (!apiKey?.trim()) {
      sendJson(response, 503, { error: "credential_unavailable" });
      return;
    }

    let body: Buffer | undefined;
    if (request.method === "POST") {
      const declaredLength = Number(request.headers["content-length"] ?? 0);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        sendJson(response, 413, { error: "request_too_large" });
        request.resume();
        return;
      }
      try {
        body = await readBody(request);
      } catch (error) {
        sendJson(response, error instanceof BodyTooLargeError ? 413 : 400, {
          error: error instanceof BodyTooLargeError ? "request_too_large" : "invalid_request",
        });
        return;
      }
    }

    const headers: Record<string, string> = {
      authorization: "Bearer " + apiKey.trim(),
      accept: typeof request.headers.accept === "string" ? request.headers.accept : "application/json",
    };
    if (typeof request.headers["content-type"] === "string") {
      headers["content-type"] = request.headers["content-type"];
    }
    const abort = new AbortController();
    request.once("aborted", () => abort.abort());
    response.once("close", () => {
      if (!response.writableEnded) abort.abort();
    });
    try {
      const upstream = await fetcher(UPSTREAM + url.pathname + url.search, {
        method: request.method,
        headers,
        ...(body ? { body: body as unknown as BodyInit } : {}),
        redirect: "error",
        signal: abort.signal,
      });
      response.statusCode = upstream.status;
      for (const name of [
        "content-type",
        "cache-control",
        "retry-after",
        "x-request-id",
        "x-ratelimit-limit-requests",
        "x-ratelimit-remaining-requests",
        "x-ratelimit-reset-requests",
        "x-ratelimit-limit-tokens",
        "x-ratelimit-remaining-tokens",
        "x-ratelimit-reset-tokens",
      ]) {
        const value = upstream.headers.get(name);
        if (value) response.setHeader(name, value);
      }
      if (!upstream.body) {
        response.end();
        return;
      }
      const stream = Readable.fromWeb(
        upstream.body as import("node:stream/web").ReadableStream<Uint8Array>,
      );
      stream.on("error", () => response.destroy());
      stream.pipe(response);
    } catch {
      if (!response.headersSent) sendJson(response, 502, { error: "upstream_unavailable" });
      else response.destroy();
    }
  }

  return {
    async createSession() {
      let savedKey: string | undefined;
      try {
        savedKey = await options.getApiKey();
      } catch {
        return undefined;
      }
      if (!savedKey?.trim()) return undefined;
      pendingSessions += 1;
      try {
        const boundPort = await listen();
        const apiKey = randomBytes(32).toString("hex");
        const digest = tokenHash(apiKey);
        sessions.add(digest);
        let active = true;
        return {
          apiKey,
          baseURL: LOCAL_ORIGIN + ":" + boundPort + "/openai/v1",
          dispose: async () => {
            if (!active) return;
            active = false;
            sessions.delete(digest);
            await stopWhenIdle();
          },
        };
      } finally {
        pendingSessions -= 1;
        if (pendingSessions === 0 && sessions.size === 0) await stopWhenIdle();
      }
    },
    async close() {
      sessions.clear();
      const current = server;
      server = undefined;
      port = undefined;
      starting = undefined;
      if (!current) return;
      await new Promise<void>((resolve) => current.close(() => resolve()));
    },
  };
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

class BodyTooLargeError extends Error {}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += part.length;
    if (length > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}
