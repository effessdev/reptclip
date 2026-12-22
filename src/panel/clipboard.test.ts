import { test } from "node:test";
import * as assert from "node:assert/strict";
import Module from "node:module";

let lastWrittenText: string | undefined;

const originalLoad = (
  Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  }
)._load;
(
  Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  }
)._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "vscode") {
    return {
      env: {
        clipboard: {
          async writeText(text: string) {
            lastWrittenText = text;
          },
          async readText() {
            return lastWrittenText ?? "";
          },
        },
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

test.after(() => {
  (
    Module as unknown as {
      _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    }
  )._load = originalLoad;
});

// Required only after the mock above is installed: a static `import` here
// would be hoisted to a `require("./clipboard")` ahead of the patch, so
// clipboard.ts's own `import "vscode"` would hit the real, missing module
// and crash the whole test file before any test runs.
const { copyToClipboard, TIP, BLOCK_OUTPUT_HEADER, INITIAL_CONTEXT_HEADER } =
  require("./clipboard") as typeof import("./clipboard");

test("copyToClipboard adds the output header and normalizes trailing newlines", async () => {
  for (const input of [
    "abc",
    "abc\n",
    "abc\n\n",
    "abc\n\n\n",
    "abc\n\n\n\n\n",
  ]) {
    lastWrittenText = undefined;
    await copyToClipboard(input);
    assert.equal(
      lastWrittenText,
      TIP + BLOCK_OUTPUT_HEADER + "abc\n\n# Prompt\n\n",
    );
  }
});

test("copyToClipboard preserves internal newlines and only trims trailing LF", async () => {
  lastWrittenText = undefined;
  await copyToClipboard("a\n\nb\r\n\n");
  assert.equal(
    lastWrittenText,
    TIP + BLOCK_OUTPUT_HEADER + "a\n\nb\r\n\n# Prompt\n\n",
  );
});

test("copyToClipboard adds the header to empty output", async () => {
  lastWrittenText = undefined;
  await copyToClipboard("");
  assert.equal(lastWrittenText, TIP + BLOCK_OUTPUT_HEADER + "\n\n# Prompt\n\n");
});

test("copyToClipboard uses the given header", async () => {
  lastWrittenText = undefined;
  await copyToClipboard("body", INITIAL_CONTEXT_HEADER);
  assert.equal(
    lastWrittenText,
    TIP + INITIAL_CONTEXT_HEADER + "body\n\n# Prompt\n\n",
  );
});
