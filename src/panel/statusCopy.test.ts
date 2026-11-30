// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";

// `statusCopy.ts` imports vscode at runtime; record what reaches the clipboard.
const written: string[] = [];
let writeError: Error | undefined;

const fakeVscode = {
  env: {
    clipboard: {
      async writeText(text: string): Promise<void> {
        if (writeError) {
          throw writeError;
        }
        written.push(text);
      },
    },
  },
};

const originalLoad = (Module as any)._load;
(Module as any)._load = function (
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === "vscode") {
    return fakeVscode;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { handleCopyStatus, MAX_STATUS_COPY_LENGTH } =
  require("./ReptClipViewProvider/statusCopy") as typeof import(
    "./ReptClipViewProvider/statusCopy"
  );
type HostMessage = import("../core/types").HostToWebviewMessage;

test.after(() => {
  (Module as any)._load = originalLoad;
});

function collector(): { messages: HostMessage[]; post: (m: HostMessage) => void } {
  const messages: HostMessage[] = [];
  return { messages, post: (m) => messages.push(m) };
}

test("copies the full status text, including text hidden by the clamp", async () => {
  written.length = 0;
  writeError = undefined;
  const { messages, post } = collector();
  const text = `Error: Invalid commands: line 1 ${"very long detail ".repeat(200)}`;
  await handleCopyStatus(text, 7, post);

  assert.deepEqual(written, [text]);
  assert.deepEqual(messages, [{ type: "statusCopyResult", ok: true, requestId: 7 }]);
});

test("refuses a payload that is not a non-empty string", async () => {
  written.length = 0;
  for (const value of [undefined, null, 42, "", {}, ["text"]]) {
    const { messages, post } = collector();
    await handleCopyStatus(value, 1, post);
    assert.deepEqual(
      messages,
      [{ type: "statusCopyResult", ok: false, requestId: 1 }],
      String(value),
    );
  }
  assert.deepEqual(written, []);
});

test("refuses text past the cap and accepts the boundary", async () => {
  written.length = 0;
  const atLimit = "x".repeat(MAX_STATUS_COPY_LENGTH);
  const boundary = collector();
  await handleCopyStatus(atLimit, 2, boundary.post);
  assert.deepEqual(boundary.messages, [
    { type: "statusCopyResult", ok: true, requestId: 2 },
  ]);
  assert.deepEqual(written, [atLimit]);

  const overLimit = collector();
  await handleCopyStatus(`${atLimit}x`, 2, overLimit.post);
  assert.deepEqual(overLimit.messages, [
    { type: "statusCopyResult", ok: false, requestId: 2 },
  ]);
  assert.equal(written.length, 1);
});

test("reports a clipboard failure instead of a silent success", async () => {
  written.length = 0;
  writeError = new Error("clipboard unavailable");
  try {
    const { messages, post } = collector();
    await handleCopyStatus("text", 3, post);
    assert.deepEqual(messages, [
      { type: "statusCopyResult", ok: false, requestId: 3 },
    ]);
    assert.deepEqual(written, []);
  } finally {
    writeError = undefined;
  }
});

test("echoes only a finite numeric request id, otherwise 0", async () => {
  written.length = 0;
  for (const [value, expected] of [
    ["7", 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [{ id: 1 }, 0],
    [undefined, 0],
    [0, 0],
    [12, 12],
  ] as const) {
    const { messages, post } = collector();
    await handleCopyStatus("x", value, post);
    assert.deepEqual(
      messages,
      [{ type: "statusCopyResult", ok: true, requestId: expected }],
      String(value),
    );
  }
});
