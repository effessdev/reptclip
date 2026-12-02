// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { parseExecuteBlock } from "./executeParser";

test("parses a read block and keeps the body verbatim", () => {
  const parsed = parseExecuteBlock("block-type: read\ncat a.ts\ngrep x .\n");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "cat a.ts\ngrep x .\n");
});

test("parses a write block and keeps CRLF", () => {
  const body =
    "a.ts\r\n<<<<<<< SEARCH\r\nx\r\n=======\r\ny\r\n>>>>>>> REPLACE\r\n";
  const parsed = parseExecuteBlock(`block-type: write\r\n${body}`);
  assert.equal(parsed.blockType, "write");
  assert.equal(parsed.body, body);
});

test("tolerates spaces around the type and no space after the colon", () => {
  assert.equal(
    parseExecuteBlock("block-type:   read  \nx\n").blockType,
    "read",
  );
  assert.equal(parseExecuteBlock("block-type:read\nx\n").blockType, "read");
});

test("tolerates leading whitespace before the header itself", () => {
  // Stripping all whitespace from the header line is deliberately broad: it
  // also removes space/tab indentation in front of "block-type", not just
  // whitespace around the read/write value.
  assert.equal(parseExecuteBlock("   block-type: read\nx\n").blockType, "read");
  assert.equal(
    parseExecuteBlock("\tblock-type: write\nx\n").blockType,
    "write",
  );
});

test("tolerates leading blank lines and a byte-order mark", () => {
  assert.equal(parseExecuteBlock("\n\nblock-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("\uFEFFblock-type: read\nx\n").body, "x\n");
});

test("a header at the end of the clipboard is a valid empty block", () => {
  const parsed = parseExecuteBlock("block-type: read");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "");
});

test("rejects a missing header with an actionable message", () => {
  assert.throws(
    () => parseExecuteBlock("cat a.ts\n"),
    /must start with "block-type: read" or "block-type: write"/,
  );
});

test("block-type keywords are case-insensitive", () => {
  assert.equal(parseExecuteBlock("BLOCK-TYPE: READ\nx\n").blockType, "read");
  assert.equal(parseExecuteBlock("Block-Type: Write\nx\n").blockType, "write");
  assert.equal(
    parseExecuteBlock("**block-TYPE: ReAd**\nx\n").blockType,
    "read",
  );
});

test("accepts a complete triple-backtick code block", () => {
  const parsed = parseExecuteBlock("```\nblock-type: read\ncat a.ts\n```\n");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "cat a.ts\n");
});

test("accepts longer and decorated opening fences", () => {
  const parsed = parseExecuteBlock(
    "````text\nblock-type: write\nx.ts\n<<<<<<< SEARCH\na\n======\nb\n>>>>>>> REPLACE\n````\n",
  );
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /x\.ts/);

  assert.equal(
    parseExecuteBlock("   ```markdown\nblock-type: read\ncat a.ts\n   ```")
      .body,
    "cat a.ts\n",
  );
});

test("does not unwrap mismatched or incomplete code fences", () => {
  assert.throws(
    () => parseExecuteBlock("```\nblock-type: read\ncat a.ts\n"),
    /must start with/,
  );
  assert.throws(
    () => parseExecuteBlock("````\nblock-type: read\ncat a.ts\n```\n"),
    /must start with/,
  );
});

test("tolerates leading blank lines and a byte-order mark", () => {
  assert.equal(parseExecuteBlock("\n\nblock-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("\uFEFFblock-type: read\nx\n").body, "x\n");
});

test("a header at the end of the clipboard is a valid empty block", () => {
  const parsed = parseExecuteBlock("block-type: read");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "");
});

test("rejects a missing header with an actionable message", () => {
  assert.throws(
    () => parseExecuteBlock("cat a.ts\n"),
    /must start with "block-type: read" or "block-type: write"/,
  );
});

test("two blocks pasted together are refused instead of half-run", () => {
  const text =
    "block-type: read\ncat a.ts\nblock-type: write\nf\n<<<<<<< SEARCH\nx\n=======\n y\n>>>>>>> REPLACE\n";
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a second header as the first body line is refused", () => {
  assert.throws(
    () => parseExecuteBlock("block-type: write\nblock-type: read\ncat a.ts\n"),
    /more than one block/,
  );
});

test("a REPLACE marker inside a SEARCH span is content, not a span end", () => {
  // The diff applier opens a SEARCH span only outside another span and closes
  // it only from the REPLACE section; this block is valid even though its
  // SEARCH text contains a line that starts with the closing marker.
  const text = [
    "block-type: write",
    "doc.md",
    "<<<<<<< SEARCH",
    ">>>>>>> REPLACE",
    "block-type: read",
    "=======",
    "z",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  const parsed = parseExecuteBlock(text);
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /block-type: read/);
});

test("a byte-order mark is removed even after a leading blank line", () => {
  assert.equal(parseExecuteBlock("\n\uFEFFblock-type: read\nx\n").body, "x\n");
  assert.equal(
    parseExecuteBlock("\uFEFF\uFEFFblock-type: read\nx\n").body,
    "x\n",
  );
});

test("a header split across two lines is not a header", () => {
  assert.throws(
    () => parseExecuteBlock("block-type:\nread\ncat a.ts\n"),
    /must start with/,
  );
});

test("a split second header is refused", () => {
  const text = [
    "block-type: write",
    "a.txt",
    "<<<<<<< SEARCH",
    "one",
    "=======",
    "two",
    ">>>>>>> REPLACE",
    "block-type:",
    "read",
    "cat a.txt",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a second header after a complete span is refused", () => {
  const text = [
    "block-type: write",
    "a.ts",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "y",
    ">>>>>>> REPLACE",
    "block-type: read",
    "cat a.ts",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a SEARCH marker inside a REPLACE section does not reopen the span", () => {
  const text = [
    "block-type: write",
    "a.ts",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "<<<<<<< SEARCH",
    "y",
    ">>>>>>> REPLACE",
    "block-type: read",
    "cat a.ts",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("indented markers still protect a header-shaped line inside the span", () => {
  const text = [
    "block-type: write",
    "a.ts",
    "  <<<<<<< SEARCH",
    "block-type: read",
    "  =======",
    "z",
    "  >>>>>>> REPLACE",
    "",
  ].join("\n");
  const parsed = parseExecuteBlock(text);
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /block-type: read/);
});

test("a header inside file content is not mistaken for a second block", () => {
  const parsed = parseExecuteBlock(
    "block-type: write\nnotes.md\n<<<<<<< SEARCH\nx\n=======\nblock-type: read\n>>>>>>> REPLACE\n",
  );
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /block-type: read/);
});

test("large and NUL-containing bodies are passed through", () => {
  const large = `block-type: read\n${"cat " + "a".repeat(200_000)}\n`;
  assert.equal(parseExecuteBlock(large).body.length, 200_005);
  assert.equal(
    parseExecuteBlock("block-type: read\ncat a\0b\n").body,
    "cat a\0b\n",
  );
});

test("markdown emphasis (asterisks, underscores, backticks) around the header is stripped", () => {
  assert.equal(
    parseExecuteBlock("**block-type: read**\ncat a.ts\n").blockType,
    "read",
  );
  assert.equal(
    parseExecuteBlock("__block-type: write__\nx\n").blockType,
    "write",
  );
  assert.equal(
    parseExecuteBlock("`block-type: read`\ncat a.ts\n").blockType,
    "read",
  );
  assert.equal(
    parseExecuteBlock("`**block-type: write**`\nx\n").blockType,
    "write",
  );
});

test("a leading list or blockquote marker before the header is stripped", () => {
  assert.equal(
    parseExecuteBlock("- block-type: read\ncat a.ts\n").blockType,
    "read",
  );
  assert.equal(
    parseExecuteBlock("> block-type: write\nx\n").blockType,
    "write",
  );
  assert.equal(
    parseExecuteBlock("-> block-type: read\ncat a.ts\n").blockType,
    "read",
  );
  assert.equal(
    parseExecuteBlock("--> `block-type: write`\nx\n").blockType,
    "write",
  );
});

test("combined markdown decoration and leading markers are all stripped together", () => {
  const parsed = parseExecuteBlock(
    "> - `**block-type: write**`\nf\n<<<<<<< SEARCH\n=======\nz\n>>>>>>> REPLACE\n",
  );
  assert.equal(parsed.blockType, "write");
});

test("stripping underscores does not turn block_type into a match", () => {
  // Only whitespace/asterisks/underscores/backticks and leading -/> are
  // stripped; the hyphen inside "block-type" itself must survive, so an
  // underscore in its place is a genuine typo, not a decorated header.
  assert.throws(
    () => parseExecuteBlock("block_type: read\ncat a.ts\n"),
    /must start with/,
  );
});

test("decoration stripping also permits mixed-case keywords", () => {
  assert.equal(
    parseExecuteBlock("**Block-Type: READ**\ncat a.ts\n").blockType,
    "read",
  );
});

test("a decorated second header (list item style) is still detected and refused", () => {
  const text =
    "block-type: write\na.ts\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n- block-type: read\ncat a.ts\n";
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a bare decorated block-type marker without a value is still treated as a stray header", () => {
  const text =
    "block-type: write\na.ts\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n> block-type:\ncat a.ts\n";
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a decorated header-shaped line inside a SEARCH/REPLACE span is still content, not a second block", () => {
  const text = [
    "block-type: write",
    "doc.md",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "**block-type: read**",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  const parsed = parseExecuteBlock(text);
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /\*\*block-type: read\*\*/);
});

test("a mixed-case second header is still refused", () => {
  assert.throws(
    () => parseExecuteBlock("BLOCK-TYPE: WRITE\nBLOCK-TYPE: READ\ncat a.ts\n"),
    /more than one block/,
  );
});

test("accepts triple-and-longer tilde code fences", () => {
  assert.equal(
    parseExecuteBlock("~~~text\nblock-type: read\ncat a.ts\n~~~\n").body,
    "cat a.ts\n",
  );

  const parsed = parseExecuteBlock(
    "~~~~markdown\nblock-type: write\nx.ts\n``y``\n~~~~~\n",
  );
  assert.equal(parsed.blockType, "write");
  assert.equal(parsed.body, "x.ts\n``y``\n");
});

test("does not match a tilde fence with a backtick fence", () => {
  assert.throws(
    () => parseExecuteBlock("~~~\nblock-type: read\ncat a.ts\n```\n"),
    /must start with/,
  );
});
