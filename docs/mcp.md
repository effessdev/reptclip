<!--
SPDX-FileCopyrightText: 2026 Hanzla Baig (github.com/hanzlabaig-dev)
SPDX-License-Identifier: GPL-3.0-only
-->

# ReptClip MCP server

ReptClip can run an [MCP](https://modelcontextprotocol.io) server so that an AI
tool reads and (if you allow it) edits your project directly, without copying
blocks through the clipboard. It is **off by default**.

## Quick start

1. Open your project in VS Code.
2. Run **ReptClip: Start MCP Server** (or click **MCP: off** in the panel).
3. Run **ReptClip: Copy MCP Client Config**, pick the kind of client, and paste
   the result into that client's MCP settings.

The status bar shows `MCP :39277` while the server runs; click it to copy the
config, stop the server or replace the token.

| Client kind                                     | Choose                    | Needs                            |
| ----------------------------------------------- | ------------------------- | -------------------------------- |
| Desktop apps that start a local program         | **Stdio**                 | Node.js 18 or newer on your PATH |
| Editors and tools that accept a URL and headers | **HTTP**                  | nothing else                     |
| Web chat apps                                   | see [Web apps](#web-apps) | a tunnel you run                 |

Config file layouts differ between clients. The copied JSON uses the common
`mcpServers` shape; adjust the outer keys if your client documents another.

## Tools

| Tool               | What it does                                                               |
| ------------------ | -------------------------------------------------------------------------- |
| `project_overview` | File tree with line counts, `REPTCLIP.md` instructions, skills             |
| `list_files`       | Files and folders, optionally recursive                                    |
| `read_file`        | A whole file or a line range                                               |
| `outline_file`     | Symbols with line numbers                                                  |
| `search`           | Regular expression or plain text search                                    |
| `apply_changes`    | Search/Replace edits, create, delete, move. Only listed when writes are on |

Results longer than 200,000 characters are cut, with a note saying so.

## Safety

- **Local only.** The server listens on `127.0.0.1`.
- **Token.** Every request needs a random 256-bit token, kept in VS Code's
  secret storage. **Reset access token** replaces it.
- **Web pages are refused.** Requests with an unknown `Host` or `Origin` header
  are rejected, which blocks DNS rebinding.
- **Same file rules as the panel.** Files excluded by `.gitignore` or
  `.reptclipignore`, `.git`, `.reptclip` and paths outside the project are
  unreachable.
- **Secrets.** Text that looks like a credential is only sent after you allow it
  (`reptclip.warnOnSecrets`).
- **Read-only until you say otherwise** (`reptclip.mcp.allowWrites`).
- **You approve changes.** With `reptclip.mcp.requireApproval` (default), each
  change opens as a diff. Click **Apply** in the panel or status bar, or close
  the diff to reject. Deletes, moves and ignore-file edits ask once more.
- **Undo works.** MCP changes go on the panel's Undo history.
- **No surprise settings.** All `reptclip.mcp.*` settings are user settings; a
  cloned repository cannot turn the server or writing on.

Turning approval off lets a model change files unattended. File contents can
contain text written to trick a model, so keep approval on unless you trust both
the project and the tool. Even with approval off, `.vscode/`, `.github/`,
`.husky/`, `.devcontainer` and `*.code-workspace` cannot be changed, because
they can run commands. Other files, such as `package.json` scripts, can too:
review what changed.

## Web apps

A web app runs on someone else's servers and cannot reach `127.0.0.1`. You would
have to publish the port with a tunnel, which **exposes your project to the
internet**, protected by the token only.

1. Start a tunnel to `http://127.0.0.1:39277` with the tunnel tool you use.
2. Add the tunnel's hostname to `reptclip.mcp.allowedHosts`.
3. If the app cannot send an `Authorization` header, turn on
   `reptclip.mcp.allowTokenInUrl` and copy the **URL containing the token**.
   URLs tend to be logged, so reset the token when you are done.
4. Stop the tunnel afterwards.

Some web apps accept only OAuth sign-in, which this server does not implement,
and several limit custom MCP servers by plan. Check your app's documentation.
This path has not been tested against any particular web app.

For browser-based tools running on your own machine, add their origin (for
example `http://localhost:6274`) to `reptclip.mcp.allowedOrigins`.

## Troubleshooting

| Symptom                       | Fix                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| "port is in use"              | Another window runs the server. Stop it, or change `reptclip.mcp.port` and copy the config again. |
| `401`                         | The token changed. Copy the config again.                                                         |
| `403 Host not allowed`        | Add the hostname to `reptclip.mcp.allowedHosts`.                                                  |
| `403 Origin not allowed`      | Add the origin to `reptclip.mcp.allowedOrigins`.                                                  |
| "Cannot reach ReptClip"       | The server is not running in VS Code.                                                             |
| No `apply_changes` tool       | Turn on `reptclip.mcp.allowWrites`, then reconnect the client.                                    |
| Write times out in the client | The client stopped waiting before you approved. Raise its tool timeout and retry.                 |

One window serves one folder. In a multi-root workspace you are asked which one
(auto-start picks the first).

## For contributors

```
AI tool ──HTTP──────────────▶ core/mcp/httpServer.ts   security checks, transport
AI tool ──stdio─▶ mcp-stdio.ts ┘        │
                                core/mcp/protocol.ts   JSON-RPC, protocol versions
                                core/mcp/tools.ts      tool schemas and validation
                                        │
                                panel/mcp/backend.ts   dialogs, approval, Undo
                                        │
                        the same read and write pipelines as Execute Block
```

`panel/mcp/controller.ts` owns the commands, token and status bar. Everything
under `core/` is free of `vscode` imports.

The server speaks protocol `2026-07-28` (stateless) and the earlier
`initialize`-based versions back to `2024-11-05` over Streamable HTTP and stdio
(not the old HTTP+SSE transport). It is written without the official SDK because
that needs Node 20, while the oldest supported VS Code runs Node 18; the tests
check it against the official client.

Rules when adding a tool: never read or write a file directly, reuse the guarded
pipelines; validate every argument; give every dialog a timeout that means "no".
