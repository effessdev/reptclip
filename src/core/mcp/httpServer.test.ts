// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The MCP server over real sockets: the official client SDK for protocol
 * compatibility, and raw requests for the security checks.
 */

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { PassThrough } from "node:stream";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { startMcpServer, type McpServerOptions } from "./httpServer";
import { runStdioBridge } from "./stdioBridge";
import { createToolHost, type ToolBackend } from "./tools";

const TOKEN = "test-token-0123456789";

function backend(overrides: Partial<ToolBackend> = {}): ToolBackend {
  return {
    projectName: "demo",
    writesEnabled: () => false,
    projectOverview: async () => "# overview",
    read: async (command) => `read ${command.line}`,
    applyChanges: async () => "Applied",
    ...overrides,
  };
}

async function start(
  options: Partial<McpServerOptions> = {},
  overrides: Partial<ToolBackend> = {},
) {
  return startMcpServer({
    host: createToolHost(backend(overrides), "1.0.0"),
    token: TOKEN,
    port: 0,
    ...options,
  });
}

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** `fetch` cannot forge `Host`, so the raw checks use `http.request`. */
function send(
  port: number,
  options: {
    method?: string;
    path?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "POST",
        path: options.path ?? "/mcp",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${TOKEN}`,
          ...options.headers,
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode!, headers: res.headers, body }),
        );
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

const rpc = (method: string, params: unknown = {}, id: number | null = 1) =>
  JSON.stringify({
    jsonrpc: "2.0",
    ...(id === null ? {} : { id }),
    method,
    params,
  });

for (const mode of ["legacy", "auto", { pin: "2026-07-28" }] as const) {
  test(`the official client works (${JSON.stringify(mode)})`, async () => {
    const server = await start();
    const client = new Client(
      { name: "t", version: "1" },
      { versionNegotiation: { mode } },
    );
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(server.url), {
          requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
        }),
      );
      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map((tool) => tool.name),
        [
          "project_overview",
          "list_files",
          "read_file",
          "outline_file",
          "search",
        ],
      );
      const result = await client.callTool({
        name: "read_file",
        arguments: { path: "a.txt" },
      });
      assert.deepEqual(result.content, [
        { type: "text", text: "read read_file a.txt" },
      ]);
      assert.equal(result.isError, false);
      assert.match(client.getInstructions() ?? "", /read-only/);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test(`the stdio program works end to end (${JSON.stringify(mode)})`, async () => {
    const server = await start();
    const client = new Client(
      { name: "t", version: "1" },
      { versionNegotiation: { mode } },
    );
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ["--import", "tsx", path.resolve("src/mcp-stdio.ts")],
          env: { REPTCLIP_MCP_URL: server.url, REPTCLIP_MCP_TOKEN: TOKEN },
        }),
      );
      const result = await client.callTool({
        name: "project_overview",
        arguments: {},
      });
      assert.deepEqual(result.content, [{ type: "text", text: "# overview" }]);
    } finally {
      await client.close();
      await server.close();
    }
  });
}

test("requests without the right token, host or origin are refused", async () => {
  const server = await start({ allowedOrigins: ["http://ok.example"] });
  const body = rpc("tools/list");
  const status = async (headers: Record<string, string>) =>
    (await send(server.port, { headers, body })).status;
  try {
    assert.equal(await status({}), 200);
    assert.equal(await status({ Authorization: "Bearer nope" }), 401);
    assert.equal(await status({ Authorization: "" }), 401);
    // DNS rebinding: a foreign name that resolves to this machine.
    assert.equal(await status({ Host: `evil.example:${server.port}` }), 403);
    assert.equal(await status({ Origin: "http://evil.example" }), 403);
    assert.equal(await status({ Origin: "null" }), 403);
    const allowed = await send(server.port, {
      headers: { Origin: "http://ok.example" },
      body,
    });
    assert.equal(allowed.status, 200);
    assert.equal(
      allowed.headers["access-control-allow-origin"],
      "http://ok.example",
    );
    // The token in the URL is off unless enabled.
    const inUrl = await send(server.port, {
      path: `/mcp/${TOKEN}`,
      headers: { Authorization: "" },
      body,
    });
    assert.equal(inUrl.status, 401);
  } finally {
    await server.close();
  }
});

test("a tunnel host and a token in the URL work when allowed", async () => {
  const server = await start({
    allowedHosts: ["my.tunnel.example"],
    allowTokenInUrl: true,
  });
  try {
    const reply = await send(server.port, {
      path: `/mcp/${TOKEN}`,
      headers: { Authorization: "", Host: "my.tunnel.example" },
      body: rpc("tools/list"),
    });
    assert.equal(reply.status, 200);
  } finally {
    await server.close();
  }
});

test("malformed requests get the matching status and error code", async () => {
  const server = await start();
  const check = async (
    options: Parameters<typeof send>[1],
    status: number,
    code?: number,
  ) => {
    const reply = await send(server.port, options);
    assert.equal(reply.status, status, `${options?.body?.slice(0, 80)}`);
    if (code !== undefined) {
      assert.equal(JSON.parse(reply.body).error.code, code, reply.body);
    }
  };
  const meta = (version: string) => ({
    _meta: {
      "io.modelcontextprotocol/protocolVersion": version,
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  });
  try {
    await check({ method: "GET" }, 405);
    await check({ method: "DELETE" }, 405);
    await check({ path: "/other" }, 404);
    await check({ headers: { "Content-Type": "text/plain" } }, 415);
    await check({ body: "{" }, 400, -32700);
    await check({ body: `[${rpc("ping")}]` }, 400, -32600);
    await check({ body: "x".repeat(6 * 1024 * 1024) }, 413);
    await check({ body: rpc("notifications/initialized", {}, null) }, 202);
    await check({ body: rpc("resources/list") }, 200, -32601);
    await check(
      {
        headers: { "MCP-Protocol-Version": "1999-01-01" },
        body: rpc("tools/list"),
      },
      400,
      -32022,
    );
    // Modern requests: headers must agree with the body.
    const headers = {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/list",
    };
    await check({ headers, body: rpc("tools/list", meta("2026-07-28")) }, 200);
    await check(
      {
        headers: { ...headers, "Mcp-Method": "tools/call" },
        body: rpc("tools/list", meta("2026-07-28")),
      },
      400,
      -32020,
    );
    await check({ body: rpc("tools/list", meta("2026-07-28")) }, 400, -32020);
    await check(
      {
        headers: { ...headers, "MCP-Protocol-Version": "2099-01-01" },
        body: rpc("tools/list", meta("2099-01-01")),
      },
      400,
      -32022,
    );
    await check(
      {
        headers: { ...headers, "Mcp-Method": "ping" },
        body: rpc("ping", meta("2026-07-28")),
      },
      404,
      -32601,
    );
  } finally {
    await server.close();
  }
});

test("closing a modern request cancels the running tool", async () => {
  let aborted!: () => void;
  const cancelled = new Promise<void>((resolve) => (aborted = resolve));
  const server = await start(
    { keepAliveMs: 10 },
    {
      projectOverview: (signal) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => {
            aborted();
            resolve("");
          });
        }),
    },
  );
  const controller = new AbortController();
  try {
    const response = await fetch(server.url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/call",
        "Mcp-Name": "project_overview",
      },
      body: rpc("tools/call", {
        name: "project_overview",
        arguments: {},
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      }),
    });
    // A keep-alive arrives while the tool is still running.
    const first = await response.body!.getReader().read();
    assert.match(Buffer.from(first.value!).toString(), /keep-alive/);
    controller.abort();
    await cancelled;
  } finally {
    await server.close();
  }
});

test("the bridge explains how to fix an unreachable editor", async () => {
  const server = await start();
  const url = server.url;
  await server.close();
  const input = new PassThrough();
  const output = new PassThrough();
  const done = runStdioBridge({ url, token: TOKEN, input, output });
  input.write(`${rpc("tools/list", {}, 7)}\n`);
  const line = await new Promise<string>((resolve) =>
    output.once("data", (data) => resolve(String(data))),
  );
  const reply = JSON.parse(line);
  assert.equal(reply.id, 7);
  assert.match(reply.error.message, /Start MCP Server/);
  input.end();
  await done;
});

test("the bridge reports a wrong token against the request's id", async () => {
  const server = await start();
  const input = new PassThrough();
  const output = new PassThrough();
  const done = runStdioBridge({
    url: server.url,
    token: "wrong",
    input,
    output,
  });
  try {
    input.write(`${rpc("tools/list", {}, 9)}\n`);
    const line = await new Promise<string>((resolve) =>
      output.once("data", (data) => resolve(String(data))),
    );
    assert.equal(JSON.parse(line).id, 9);
    assert.match(line, /token/);
  } finally {
    input.end();
    await done;
    await server.close();
  }
});
