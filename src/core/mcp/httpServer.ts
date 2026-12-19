// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * MCP "Streamable HTTP" transport on the loopback interface.
 *
 * This is the security boundary of the MCP feature, so every request passes
 * the same checks in this order:
 *
 *   1. `Host`   - blocks DNS rebinding (a web page pointing its own domain at
 *                 127.0.0.1).
 *   2. `Origin` - browsers always send it on cross-site requests; an unknown
 *                 one is refused. Programs that are not browsers send none.
 *   3. token    - a random secret, as `Authorization: Bearer <token>` or, only
 *                 when explicitly enabled, as the last part of the URL.
 *
 * The server binds to 127.0.0.1 only. Reaching it from another machine takes a
 * tunnel that the user starts on purpose.
 */

import * as crypto from "crypto";
import * as http from "http";
import { decodeHeaderValue } from "./headers";
import {
  ErrorCode,
  LEGACY_VERSIONS,
  META_CAPABILITIES,
  MODERN_VERSIONS,
  errorResponse,
  handleRequest,
  isObject,
  modernVersionOf,
  type RequestId,
  type RpcRequest,
  type RpcResponse,
  type ToolHost,
} from "./protocol";

export const MCP_PATH = "/mcp";

/** Large enough for a big write block, small enough to bound memory. */
const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** Tool calls running at once; more than this is refused, not queued. */
const MAX_ACTIVE_CALLS = 8;
/** Keeps a slow call (waiting for the user's approval) from timing out. */
const KEEP_ALIVE_MS = 10_000;

export interface McpServerOptions {
  host: ToolHost;
  token: string;
  /** 0 picks a free port, which the tests use. */
  port: number;
  /** Extra `Host` values to accept, e.g. a tunnel's hostname. */
  allowedHosts?: readonly string[];
  /** Exact browser origins to accept, e.g. `http://localhost:6274`. */
  allowedOrigins?: readonly string[];
  /** Also accept `/mcp/<token>`, for clients that cannot set headers. */
  allowTokenInUrl?: boolean;
  keepAliveMs?: number;
}

export interface McpServer {
  port: number;
  url: string;
  close(): Promise<void>;
}

/** Compares secrets in constant time, whatever their lengths. */
function sameSecret(a: string, b: string): boolean {
  const digest = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body?: unknown,
  headers: Record<string, string> = {},
): void {
  if (body === undefined) {
    res.writeHead(status, headers).end();
    return;
  }
  res
    .writeHead(status, { "Content-Type": "application/json", ...headers })
    .end(JSON.stringify(body));
}

/** Reads the whole request body, or resolves `undefined` when it is too big. */
function readBody(req: http.IncomingMessage): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      // Keep draining so the client can read the error response.
      tooBig ||= size > MAX_BODY_BYTES;
      if (!tooBig) {
        chunks.push(chunk);
      }
    });
    req.on("end", () =>
      resolve(tooBig ? undefined : Buffer.concat(chunks).toString("utf8")),
    );
    req.on("error", reject);
  });
}

/**
 * Checks the protocol version of a request against its headers. Returns the
 * error response to send with HTTP 400, or `undefined` when it is fine.
 */
function checkVersion(
  req: http.IncomingMessage,
  request: RpcRequest,
): RpcResponse | undefined {
  const { id, method, params } = request;
  const header = req.headers["mcp-protocol-version"];
  const declared = modernVersionOf(params);
  const fail = (code: number, message: string, data?: unknown) =>
    errorResponse(id, code, message, data);
  const unsupported = (requested: unknown) =>
    fail(ErrorCode.unsupportedVersion, "Unsupported protocol version", {
      supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
      requested,
    });

  if (declared === undefined) {
    // Legacy request. `initialize` negotiates in its body instead.
    if (method === "initialize" || header === undefined) {
      return undefined;
    }
    if (MODERN_VERSIONS.includes(String(header))) {
      return fail(
        ErrorCode.headerMismatch,
        "The request body does not declare the protocol version in `_meta`.",
      );
    }
    return LEGACY_VERSIONS.includes(String(header))
      ? undefined
      : unsupported(header);
  }

  if (header !== declared) {
    return fail(
      ErrorCode.headerMismatch,
      "MCP-Protocol-Version header does not match the request body.",
    );
  }
  if (typeof declared !== "string" || !MODERN_VERSIONS.includes(declared)) {
    return unsupported(declared);
  }
  if (req.headers["mcp-method"] !== method) {
    return fail(
      ErrorCode.headerMismatch,
      "Mcp-Method header does not match the request body.",
    );
  }
  if (
    method === "tools/call" &&
    decodeHeaderValue(String(req.headers["mcp-name"])) !== params.name
  ) {
    return fail(
      ErrorCode.headerMismatch,
      "Mcp-Name header does not match the request body.",
    );
  }
  if (!isObject((params._meta as Record<string, unknown>)[META_CAPABILITIES])) {
    return fail(
      ErrorCode.invalidParams,
      `_meta.${META_CAPABILITIES} is missing.`,
    );
  }
  return undefined;
}

export function startMcpServer(options: McpServerOptions): Promise<McpServer> {
  const keepAliveMs = options.keepAliveMs ?? KEEP_ALIVE_MS;
  const origins = new Set(options.allowedOrigins ?? []);
  const hosts = new Set(
    (options.allowedHosts ?? []).map((h) => h.toLowerCase()),
  );
  /** Running tool calls, so they can be cancelled. */
  /**
   * Every client reuses one token, so request ids alone are not unique: two
   * clients can both have a call "1" running. A client that sends this header
   * (the stdio bridge does, one random value per process) can cancel only its own
   * calls. Clients that send nothing share the empty scope.
   */
  const CLIENT_HEADER = "x-reptclip-client";
  const clientOf = (req: http.IncomingMessage): string =>
    String(req.headers[CLIENT_HEADER] ?? "");

  const active = new Set<{
    id: RequestId;
    client: string;
    abort: AbortController;
  }>();
  let port = options.port;

  const hostAllowed = (value: string | undefined): boolean => {
    const host = (value ?? "").toLowerCase();
    return (
      host === `127.0.0.1:${port}` ||
      host === `localhost:${port}` ||
      host === `[::1]:${port}` ||
      hosts.has(host)
    );
  };

  const authorized = (req: http.IncomingMessage, path: string): boolean => {
    if (path.startsWith(`${MCP_PATH}/`)) {
      return (
        options.allowTokenInUrl === true &&
        sameSecret(path.slice(MCP_PATH.length + 1), options.token)
      );
    }
    const match = /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? "");
    return match !== null && sameSecret(match[1], options.token);
  };

  /** Runs a request; tool calls stream so the connection stays alive. */
  const answer = async (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    request: RpcRequest,
  ): Promise<void> => {
    const modern = modernVersionOf(request.params) !== undefined;
    const respond = (response: RpcResponse) => {
      const notFound = response.error?.code === ErrorCode.methodNotFound;
      sendJson(res, modern && notFound ? 404 : 200, response);
    };

    if (request.method !== "tools/call") {
      respond(
        await handleRequest(
          options.host,
          request,
          new AbortController().signal,
        ),
      );
      return;
    }
    if (active.size >= MAX_ACTIVE_CALLS) {
      respond(
        errorResponse(
          request.id,
          ErrorCode.internal,
          "Too many tool calls are running. Try again shortly.",
        ),
      );
      return;
    }

    const call = {
      id: request.id,
      client: clientOf(req),
      abort: new AbortController(),
    };
    active.add(call);
    const stream = (req.headers.accept ?? "").includes("text/event-stream");
    let timer: NodeJS.Timeout | undefined;
    // The client may have left while its body was being read.
    if (modern && res.destroyed) {
      call.abort.abort();
    }
    // In the modern protocol, closing the response is how a client cancels.
    // Legacy clients send `notifications/cancelled` instead.
    res.on("close", () => {
      if (modern && !res.writableEnded) {
        call.abort.abort();
      }
    });

    try {
      if (stream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "X-Accel-Buffering": "no",
        });
        res.flushHeaders();
        const meta = request.params._meta;
        const progressToken = isObject(meta) ? meta.progressToken : undefined;
        let ticks = 0;
        timer = setInterval(() => {
          ticks += 1;
          res.write(
            progressToken === undefined
              ? ": keep-alive\n\n"
              : `event: message\ndata: ${JSON.stringify({
                  jsonrpc: "2.0",
                  method: "notifications/progress",
                  params: { progressToken, progress: ticks },
                })}\n\n`,
          );
        }, keepAliveMs);
      }
      const response = await handleRequest(
        options.host,
        request,
        call.abort.signal,
      );
      if (res.destroyed) {
        return;
      }
      if (stream) {
        res.end(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
      } else {
        respond(response);
      }
    } finally {
      clearInterval(timer);
      active.delete(call);
    }
  };

  const handle = async (
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> => {
    const path = (req.url ?? "").split("?")[0];
    const reject = (status: number, message: string, headers = {}) =>
      sendJson(
        res,
        status,
        errorResponse(null, ErrorCode.invalidRequest, message),
        headers,
      );

    if (!hostAllowed(req.headers.host)) {
      return reject(403, "Host not allowed.");
    }
    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (!origins.has(origin)) {
        return reject(403, "Origin not allowed.");
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    if (path !== MCP_PATH && !path.startsWith(`${MCP_PATH}/`)) {
      return reject(404, "Not found.");
    }
    if (req.method === "OPTIONS") {
      // A browser's preflight carries no token; it grants nothing by itself.
      res.writeHead(204, {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers":
          req.headers["access-control-request-headers"] ?? "Authorization",
      });
      res.end();
      return;
    }
    if (!authorized(req, path)) {
      return reject(401, "Missing or wrong token.", {
        "WWW-Authenticate": "Bearer",
      });
    }
    if (req.method !== "POST") {
      return reject(405, "Only POST is supported.", { Allow: "POST, OPTIONS" });
    }
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
      return reject(415, "Content-Type must be application/json.");
    }

    const body = await readBody(req);
    if (body === undefined) {
      return reject(413, "Request body is too large.");
    }
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      return sendJson(
        res,
        400,
        errorResponse(null, ErrorCode.parse, "Invalid JSON."),
      );
    }
    if (!isObject(message) || message.jsonrpc !== "2.0") {
      return reject(400, "Expected one JSON-RPC 2.0 message.");
    }

    const { id, method } = message;
    const params = isObject(message.params) ? message.params : {};
    if (typeof method !== "string" || id === undefined) {
      // A notification (or a stray response): accept it, answer nothing.
      if (method === "notifications/cancelled") {
        const client = clientOf(req);
        const matches = [...active].filter(
          (c) => c.id === params.requestId && c.client === client,
        );
        // Still ambiguous for clients that identify nothing; never guess.
        if (matches.length === 1) {
          matches[0].abort.abort();
        }
      }
      return sendJson(res, 202);
    }
    if (typeof id !== "string" && typeof id !== "number") {
      return reject(400, "`id` must be a string or a number.");
    }

    if (message.params !== undefined && !isObject(message.params)) {
      return sendJson(
        res,
        400,
        errorResponse(
          id,
          ErrorCode.invalidParams,
          "`params` must be an object.",
        ),
      );
    }

    const request: RpcRequest = { id, method, params };
    const versionError = checkVersion(req, request);
    if (versionError) {
      return sendJson(res, 400, versionError);
    }
    await answer(req, res, request);
  };

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.warn("ReptClip MCP: request failed.", err);
      if (res.headersSent) {
        res.end();
      } else {
        sendJson(
          res,
          500,
          errorResponse(null, ErrorCode.internal, "Internal error."),
        );
      }
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => {
      server.off("error", reject);
      port = (server.address() as { port: number }).port;
      resolve({
        port,
        url: `http://127.0.0.1:${port}${MCP_PATH}`,
        close: () =>
          new Promise<void>((done) => {
            for (const call of active) {
              call.abort.abort();
            }
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
