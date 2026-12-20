// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Command-line entry of the stdio bridge, built to `dist/mcp-stdio.js`.
 * The address and token come from the environment so they never show up in a
 * process list. See `docs/mcp.md`.
 */

import { runStdioBridge } from "./core/mcp/stdioBridge";

const url = process.env.REPTCLIP_MCP_URL;
const token = process.env.REPTCLIP_MCP_TOKEN;

if (!url || !token) {
  process.stderr.write(
    "Set REPTCLIP_MCP_URL and REPTCLIP_MCP_TOKEN. In VS Code run " +
      '"ReptClip: Copy MCP Client Config".\n',
  );
  process.exitCode = 1;
} else {
  void runStdioBridge({
    url,
    token,
    input: process.stdin,
    output: process.stdout,
  });
}
