// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * HTTP header values must be plain ASCII. MCP wraps anything else (a tool name
 * with accents, say) in a `=?base64?...?=` marker. Shared by the server, which
 * decodes, and the stdio bridge, which encodes.
 */
const WRAPPED = /^=\?base64\?(.*)\?=$/;

export function encodeHeaderValue(value: string): string {
  const safe = /^[\x21-\x7E]([\x20-\x7E]*[\x21-\x7E])?$/.test(value);
  return safe && !WRAPPED.test(value)
    ? value
    : `=?base64?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

export function decodeHeaderValue(value: string): string {
  const match = WRAPPED.exec(value);
  return match ? Buffer.from(match[1], "base64").toString("utf8") : value;
}
