<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# ReptClip MCP server

ReptClip can run an [MCP](https://modelcontextprotocol.io) server so that an AI
tool reads and (if you allow it) edits your project directly, without copying
blocks through the clipboard. It is **off by default**.

## Quick start

1. Open your project in VS Code.
2. Click **MCP: off** in the VS Code status bar and choose **Turn MCP on**.
3. Click the status-bar item again, choose **Connect AI tool**, and pick your tool. This also starts the server if needed.

| Tool                                                          | What happens                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Chatbot website (like Claude.ai or chatgpt.com)               | Make the port public in VS Code and get a URL to add                            |
| Claude Desktop                                                | Its config file is updated for you (needs Node.js 18+). Quit and reopen the app |
| Another tool                                                   | The config is copied; paste it into that tool's MCP settings                    |

See [Web apps](#web-apps) before connecting a website.

Automatic setup changes only the `reptclip` entry, backs the file up as
`<name>.reptclip-backup`, and leaves a file it cannot parse untouched. The same
setup is available as **ReptClip: Connect AI Tool (MCP)**.

To set a tool up by hand, run **ReptClip: Copy MCP Client Config**.

Click the **MCP: on/off** status-bar item to connect a tool, copy its config,
start or stop the server, or replace the token.

| Client kind                                     | Choose                    | Needs                            |
| ----------------------------------------------- | ------------------------- | -------------------------------- |
| Desktop apps that start a local program         | **Stdio**                 | Node.js 18 or newer on your PATH |
| Editors and tools that accept a URL and headers | **HTTP**                  | nothing else                     |
| Web chat apps                                   | see [Web apps](#web-apps) | a tunnel you run                 |

Config file layouts differ between clients. The copied JSON uses the common
`mcpServers` shape; adjust the outer keys if your client documents another.

## Connection guides

Start with **MCP: off** in the status bar, then choose **Connect AI tool**.

### Claude Desktop app

1. Install the app from claude.ai/download, open it once and sign in.
2. **Connect AI tool** → **Claude Desktop app** → allow editing if you want it.
3. Quit Claude completely (tray icon → Quit) and open it again.
4. Ask: "List my project files with reptclip."

If VS Code says the app was not found, the app has not been opened yet, or this
window is remote (WSL, SSH). Use **Another tool (copy config)** instead.

### Chatbot website (like Claude.ai or chatgpt.com)

Nothing to install, but the project becomes reachable from the internet.

1. **Connect AI tool** → **Connect to a chatbot website (like Claude.ai or
   chatgpt.com)**.
2. In the **Ports** tab: **Forward a Port** → `39277` → right-click it → **Port
   Visibility → Public**. Paste the forwarded address when asked.
3. The MCP URL is copied. In your chatbot, add a custom MCP connector/server,
   paste the URL, and choose **no authentication**.
   If you already added the same URL, you do not need to add it again. Update
   the connector only if the public tunnel URL changes or you reset the MCP
   access token. It works while the MCP server and port forwarding are active.
4. When finished, stop forwarding and run **Reset MCP Access Token**.

The same URL setup works with other chatbot websites that support MCP over
Streamable HTTP and accept a URL without separate authentication. Some plans
do not offer custom connectors; see [Web apps](#web-apps).

### Cursor or any other tool

Choose **Another tool (copy config)** in **Connect AI tool**, or run
**ReptClip: Copy MCP Client Config**. For Cursor, choose **HTTP** and paste the
copied config into Cursor's MCP settings. Other tools can use **Stdio** or
**HTTP**, depending on what they support.

### Editing

Editing is off until you allow it in **Connect AI tool** or turn on
`reptclip.mcp.allowWrites`. Each change then opens as a diff in VS Code: click
**Apply** in the notification. The AI tool waits for you, so reconnect it after
turning editing on and keep an eye on VS Code.

You can also type into the proposed side of the diff before you click Apply. The
AI tool is told that you changed it, so it reads the file again before editing
further. Unlike clipboard-watched Write Blocks, a failed edit is not skipped
(`reptclip.collectFailedCommands` does not apply here): the whole change is
refused and the AI is told why, so it can try again.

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
  secret storage. **Reset access token** replaces it but does not update client
  settings; update the URL or config in each AI tool afterward.
- **Web pages are refused.** Requests with an unknown `Host` or `Origin` header
  are rejected, which blocks DNS rebinding.
- **Same file rules as the panel.** Files excluded by `.gitignore` or
  `.reptclipignore`, `.git`, `.reptclip` and paths outside the project are
  unreachable. The exception is `reptclip.overrideGitignore`: when it is on, a
  `.reptclipignore` negation can make a Git-ignored file readable over MCP, as
  in the panel. `.git`, `.reptclip` and paths outside the project stay blocked
  either way.
- **Secrets.** Text that looks like a credential is only sent after you allow it
  (`reptclip.warnOnSecrets`).
- **Read-only until you say otherwise** (`reptclip.mcp.allowWrites`).
  **Connect AI tool** asks whether to allow editing, and turns on
  `reptclip.mcp.requireApproval` when you say yes. A diff that nobody answers
  within 10 minutes is dropped.
- **You approve changes.** With `reptclip.mcp.requireApproval` (default), each
  change opens as a diff. Click **Apply** or **Reject** in the notification, or close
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

**Connect AI tool** walks you through it: forward port `39277` in VS Code's
**Ports** view, set its visibility to **Public**, and paste the forwarded
address. It then adds the hostname to `reptclip.mcp.allowedHosts`, turns on
`reptclip.mcp.allowTokenInUrl` and copies the link to add in the web app.

Any other HTTPS tunnel works too. URLs tend to be logged, so when you are done
stop forwarding the port and run **ReptClip: Reset MCP Access Token**.

Some web apps accept only OAuth sign-in, which this server does not implement,
and several limit custom MCP servers by plan. Check your app's documentation.
This path has not been tested against any particular web app.

For browser-based tools running on your own machine, add their origin (for
example `http://localhost:6274`) to `reptclip.mcp.allowedOrigins`.

## Troubleshooting

| Symptom                       | Fix                                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| "port is in use"              | Another window runs the server. Stop it, or change `reptclip.mcp.port` and copy the config again.                                                    |
| `401`                         | The token changed. Copy the config again.                                                                                                            |
| `403 Host not allowed`        | Add the hostname to `reptclip.mcp.allowedHosts`.                                                                                                     |
| `403 Origin not allowed`      | Add the origin to `reptclip.mcp.allowedOrigins`.                                                                                                     |
| "Cannot reach ReptClip"       | The server is not running in VS Code.                                                                                                                |
| The AI rewrites a whole file  | The notification says "REPLACE THE WHOLE FILE": choose **Reject**. A failed edit now tells the AI to re-read the file and retry with a smaller edit. |
| No `apply_changes` tool       | Turn on `reptclip.mcp.allowWrites`, then reconnect the client.                                                                                       |
| Write times out in the client | The client stopped waiting before you approved. Raise its tool timeout and retry.                                                                    |

One window serves one folder. In a multi-root workspace you are asked which one
(auto-start picks the first).

## Settings

All are user settings. `allowWrites` and `requireApproval` apply to the next
request. Changing `port`, `allowedHosts`, `allowedOrigins` or `allowTokenInUrl`
restarts a running server.

| Setting                        | Default | What it does                                            |
| ------------------------------ | ------- | ------------------------------------------------------- |
| `reptclip.mcp.autoStart`       | `false` | Start the server when VS Code opens a folder.           |
| `reptclip.mcp.port`            | `39277` | Local port of the server.                               |
| `reptclip.mcp.allowWrites`     | `false` | Let the AI tool change files.                           |
| `reptclip.mcp.requireApproval` | `true`  | Show every change as a diff that you approve.           |
| `reptclip.mcp.allowedHosts`    | `[]`    | Extra `Host` values to accept, such as a tunnel's name. |
| `reptclip.mcp.allowedOrigins`  | `[]`    | Browser origins allowed to call the server.             |
| `reptclip.mcp.allowTokenInUrl` | `false` | Also accept the token inside the URL (for web apps).    |

## For contributors

```
AI tool ──HTTP──────────────▶ core/mcp/httpServer.ts   security checks, transport
AI tool ──stdio─▶ mcp-stdio.ts ┘        │
                                core/mcp/protocol.ts   JSON-RPC, protocol versions
                                core/mcp/tools.ts      tool schemas and validation
                                        │
                                panel/mcp/backend.ts   dialogs, approval, Undo
                                        │
                        the same read and write pipelines used by clipboard watching
```

`panel/mcp/controller.ts` owns the commands and token,
`panel/mcp/connect.ts` the guided setup, and `core/mcp/clientConfig.ts` the
safe editing of other apps' config files. Everything
under `core/` is free of `vscode` imports.

The server speaks protocol `2026-07-28` (stateless) and the earlier
`initialize`-based versions back to `2024-11-05` over Streamable HTTP and stdio
(not the old HTTP+SSE transport). It is written without the official SDK because
that needs Node 20, while the oldest supported VS Code runs Node 18; the tests
check it against the official client.

Rules when adding a tool: never read or write a file directly, reuse the guarded
pipelines; validate every argument; give every dialog a timeout that means "no".
