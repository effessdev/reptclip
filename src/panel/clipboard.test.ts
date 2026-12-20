import { test } from "node:test";
import * as assert from "node:assert/strict";
import Module from "node:module";
import { copyToClipboard } from "./clipboard";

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

test("copyToClipboard normalizes trailing newlines to exactly three", async () => {
  for (const input of [
    "abc",
    "abc\n",
    "abc\n\n",
    "abc\n\n\n",
    "abc\n\n\n\n\n",
  ]) {
    lastWrittenText = undefined;
    await copyToClipboard(input);
    assert.equal(lastWrittenText, "abc\n\n\n");
  }
});

test("copyToClipboard preserves internal newlines and only trims trailing LF", async () => {
  lastWrittenText = undefined;
  await copyToClipboard("a\n\nb\r\n\n");
  assert.equal(lastWrittenText, "a\n\nb\r\n\n\n\n");
});
