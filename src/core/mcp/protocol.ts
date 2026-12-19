// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The MCP (Model Context Protocol) message layer, with no networking and no
 * `vscode` import, so it can be read and tested on its own.
 *
 * MCP is JSON-RPC 2.0. Two generations of the protocol are in use and this
 * server speaks both:
 *
 * - "modern" (2026-07-28): stateless. Every request names its protocol version
 *   in `params._meta`, and the client may call `server/discover` first.
 * - "legacy" (2025-11-25 and older): the client starts with an `initialize`
 *   handshake and sends no `_meta` version afterwards.
 *
 * Only tools are offered. No session state is kept for either generation.
 */

export const MODERN_VERSIONS: readonly string[] = ["2026-07-28"];
export const LEGACY_VERSIONS: readonly string[] = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
];

export const META_VERSION = "io.modelcontextprotocol/protocolVersion";
export const META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
export const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

export const ErrorCode = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
} as const;

export type RequestId = string | number;

export interface RpcRequest {
  id: RequestId;
  method: string;
  params: Record<string, unknown>;
}

export interface RpcResponse {
  jsonrpc: "2.0";
  id: RequestId | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
}

export interface ToolResult {
  text: string;
  isError: boolean;
}

/** What the protocol layer needs from whoever actually runs the tools. */
export interface ToolHost {
  serverInfo: { name: string; version: string };
  /** Short usage guide handed to the model when it connects. */
  instructions(): string;
  listTools(): ToolDefinition[];
  /** Throws `UnknownToolError` for a name that is not in `listTools()`. */
  callTool(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<ToolResult>;
}

export class UnknownToolError extends Error {}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorResponse(
  id: RequestId | null,
  code: number,
  message: string,
  data?: unknown,
): RpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

/** The version a modern request declares, or `undefined` for a legacy one. */
export function modernVersionOf(
  params: Record<string, unknown>,
): unknown | undefined {
  return isObject(params._meta) ? params._meta[META_VERSION] : undefined;
}

/**
 * Runs one validated request and returns the response to send. It never
 * throws: every failure becomes a JSON-RPC error or an `isError` tool result,
 * so a client is never left waiting for an answer.
 */
export async function handleRequest(
  host: ToolHost,
  request: RpcRequest,
  signal: AbortSignal,
): Promise<RpcResponse> {
  const { id, method, params } = request;
  const modern = modernVersionOf(params) !== undefined;
  const capabilities = { tools: { listChanged: false } };

  // Modern results carry a type and the server's identity; legacy ones do not.
  const reply = (result: Record<string, unknown>): RpcResponse => ({
    jsonrpc: "2.0",
    id,
    result: modern
      ? {
          resultType: "complete",
          ...result,
          _meta: { [META_SERVER_INFO]: host.serverInfo },
        }
      : result,
  });
  // The tool list depends on a setting, so it must not be cached.
  const caching = modern ? { ttlMs: 0, cacheScope: "private" } : {};

  try {
    if (method === "tools/list") {
      return reply({ tools: host.listTools(), ...caching });
    }
    if (method === "tools/call") {
      const name = params.name;
      const args = params.arguments === undefined ? {} : params.arguments;
      if (typeof name !== "string" || !isObject(args)) {
        return errorResponse(
          id,
          ErrorCode.invalidParams,
          "tools/call needs a string `name` and an object `arguments`.",
        );
      }
      const result = await host.callTool(name, args, signal);
      return reply({
        content: [{ type: "text", text: result.text }],
        isError: result.isError,
      });
    }
    if (modern && method === "server/discover") {
      return reply({
        supportedVersions: MODERN_VERSIONS,
        capabilities,
        instructions: host.instructions(),
        ...caching,
      });
    }
    if (!modern && method === "initialize") {
      const wanted = params.protocolVersion;
      return reply({
        // Echo a version we know; otherwise offer our newest and let the
        // client decide whether it can live with it.
        protocolVersion:
          typeof wanted === "string" && LEGACY_VERSIONS.includes(wanted)
            ? wanted
            : LEGACY_VERSIONS[0],
        capabilities,
        serverInfo: host.serverInfo,
        instructions: host.instructions(),
      });
    }
    if (!modern && method === "ping") {
      return reply({});
    }
    return errorResponse(
      id,
      ErrorCode.methodNotFound,
      `Method not found: ${method}`,
    );
  } catch (err) {
    if (err instanceof UnknownToolError) {
      return errorResponse(id, ErrorCode.invalidParams, err.message);
    }
    return errorResponse(
      id,
      ErrorCode.internal,
      err instanceof Error ? err.message : String(err),
    );
  }
}
