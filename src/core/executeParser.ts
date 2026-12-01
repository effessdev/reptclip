// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export type ExecuteBlockType = "read" | "write";

export interface ParsedExecuteBlock {
  blockType: ExecuteBlockType;
  body: string;
}

// The clipboard is exactly one block: a `block-type: read` or
// `block-type: write` header on its own first line, followed by the body
// that header's pipeline should run on. A paste can never mix both kinds.
const HEADER_LINE = /^block-type:\s*(read|write)\s*\r?\n/;

export function parseExecuteBlock(text: string): ParsedExecuteBlock {
  const match = HEADER_LINE.exec(text.replace(/^\s*\r?\n/, ""));
  if (!match) {
    throw new Error(
      'Clipboard must start with "block-type: read" or "block-type: write".',
    );
  }
  return {
    blockType: match[1] as ExecuteBlockType,
    body: text.slice(text.indexOf(match[0]) + match[0].length),
  };
}
