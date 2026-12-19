// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Many desktop AI apps can only start a local program and talk to it over
 * stdin/stdout. This bridge is that program: it forwards each JSON-RPC line to
 * the HTTP server running inside the editor and writes the answers back.
 *
 * It holds no logic of its own, so permissions and approval dialogs behave
 * exactly as they do for HTTP clients. Nothing but protocol messages may be
 * written to the output stream.
 */

import { randomUUID } from "crypto";
import * as readline from "readline";
import { encodeHeaderValue } from "./headers";
import {
  ErrorCode,
  errorResponse,
  isObject,
  modernVersionOf,
  type RequestId,
} from "./protocol";

export interface BridgeOptions {
  url: string;
  token: string;
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

/** Yields the JSON payload of each `data:` event in a server-sent stream. */
async function* sseMessages(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const data = buffer
        .slice(0, end)
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("");
      buffer = buffer.slice(end + 2);
      if (data) {
        yield data;
      }
    }
  }
}

/** Resolves when the input closes, after cancelling whatever is still running. */
export function runStdioBridge(options: BridgeOptions): Promise<void> {
  const running = new Map<RequestId, AbortController>();
  /** Names this bridge to the server, so it can cancel only its own calls. */
  const client = randomUUID();
  /** Set by the legacy `initialize` reply and repeated on later requests. */
  let negotiated: string | undefined;

  const write = (message: string) => {
    options.output.write(`${message}\n`);
  };

  const forward = async (line: string): Promise<void> => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      write(
        JSON.stringify(
          errorResponse(null, ErrorCode.parse, "Invalid JSON on stdin."),
        ),
      );
      return;
    }
    if (!isObject(message)) {
      return;
    }
    const method = typeof message.method === "string" ? message.method : "";
    const params = isObject(message.params) ? message.params : {};
    const id = message.id as RequestId | undefined;

    if (method === "notifications/cancelled") {
      // Modern servers cancel on disconnect; legacy ones need the message too.
      running.get(params.requestId as RequestId)?.abort();
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${options.token}`,
      "X-ReptClip-Client": client,
    };
    const version = modernVersionOf(params);
    if (typeof version === "string") {
      headers["MCP-Protocol-Version"] = version;
      headers["Mcp-Method"] = method;
      if (method === "tools/call" && typeof params.name === "string") {
        headers["Mcp-Name"] = encodeHeaderValue(params.name);
      }
    } else if (negotiated && method !== "initialize") {
      headers["MCP-Protocol-Version"] = negotiated;
    }

    const abort = new AbortController();
    if (id !== undefined) {
      running.set(id, abort);
    }
    const emit = (text: string) => {
      const reply = JSON.parse(text) as unknown;
      if (
        method === "initialize" &&
        isObject(reply) &&
        isObject(reply.result)
      ) {
        negotiated = String(reply.result.protocolVersion);
      }
      // Re-serialized so that a message can never span two lines.
      write(JSON.stringify(reply));
    };

    try {
      const response = await fetch(options.url, {
        method: "POST",
        headers,
        body: line,
        signal: abort.signal,
      });
      if (id === undefined) {
        await response.body?.cancel();
        return;
      }
      const type = response.headers.get("content-type") ?? "";
      if (type.startsWith("text/event-stream") && response.body) {
        for await (const data of sseMessages(response.body)) {
          emit(data);
        }
        return;
      }
      const text = await response.text();
      const reply = text ? (JSON.parse(text) as unknown) : undefined;
      // Transport errors (bad token, ...) carry no id; attach this request's.
      if (isObject(reply) && isObject(reply.error)) {
        write(JSON.stringify({ ...reply, id }));
      } else if (reply !== undefined) {
        emit(text);
      } else {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (err) {
      if (abort.signal.aborted || id === undefined) {
        return;
      }
      const reason = err instanceof Error ? err.message : String(err);
      write(
        JSON.stringify(
          errorResponse(
            id,
            ErrorCode.internal,
            `Cannot reach ReptClip at ${options.url} (${reason}). Start the MCP server in VS Code: "ReptClip: Start MCP Server".`,
          ),
        ),
      );
    } finally {
      if (id !== undefined && running.get(id) === abort) {
        running.delete(id);
      }
    }
  };

  const lines = readline.createInterface({
    input: options.input,
    crlfDelay: Infinity,
  });
  lines.on("line", (line) => {
    if (line.trim()) {
      void forward(line);
    }
  });
  return new Promise((resolve) => {
    lines.on("close", () => {
      // The app is gone. Dropping the connection is enough for modern calls,
      // but a legacy call would stay queued behind an editor dialog, so tell
      // the server which of this bridge's calls were abandoned.
      const cancelled = [...running.keys()].map((requestId) =>
        fetch(options.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${options.token}`,
            "X-ReptClip-Client": client,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            method: "notifications/cancelled",
            params: { requestId },
          }),
        })
          .then((response) => response.body?.cancel())
          .catch(() => undefined),
      );
      for (const abort of running.values()) {
        abort.abort();
      }
      // Do not keep the process alive for a server that does not answer.
      const patience = new Promise((done) => setTimeout(done, 1000).unref());
      void Promise.race([Promise.all(cancelled), patience]).then(() =>
        resolve(),
      );
    });
  });
}
