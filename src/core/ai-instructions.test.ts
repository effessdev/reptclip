// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";

/**
 * `src/core/ai-instructions.md` is the product's contract with the model, and
 * nothing tested it: tests run from source, while the file reaches the bundle
 * through esbuild's text loader, so a lost section or a mangled rule would
 * ship silently. These checks read the file the bundle is built from and pin
 * the parts the read/apply pipelines depend on.
 */
const INSTRUCTIONS = readFileSync(
  path.resolve("src/core/ai-instructions.md"),
  "utf8",
);

test("the instructions still define both block types", () => {
  assert.match(INSTRUCTIONS, /block-type: read/);
  assert.match(INSTRUCTIONS, /block-type: write/);
});

test("the read commands include outline and the strict cat rule", () => {
  assert.match(INSTRUCTIONS, /`outline <path>`/);
  assert.match(
    INSTRUCTIONS,
    /You MUST NOT use `cat` on a file larger than about 200 lines/,
  );
  assert.match(INSTRUCTIONS, /`read-lines <path> <start_line> \[end_line\]`/);
});

test("the write rules still require a path above every SEARCH marker", () => {
  assert.match(INSTRUCTIONS, /<<<<<<< SEARCH/);
  assert.match(INSTRUCTIONS, />>>>>>> REPLACE/);
  assert.match(INSTRUCTIONS, /path is repeated above every operation/i);
});

test("the file is not empty and carries its SPDX header", () => {
  assert.ok(INSTRUCTIONS.length > 2000, `only ${INSTRUCTIONS.length} bytes`);
  assert.match(INSTRUCTIONS, /SPDX-License-Identifier: GPL-3\.0-only/);
});
