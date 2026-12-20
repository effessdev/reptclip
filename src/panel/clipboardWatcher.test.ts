import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ClipboardWatcher } from "./clipboardWatcher";

const readBlock = "block-type: read\ncat a.txt\n";
const writeBlock = "block-type: write\na.txt\ncreate\n";

test("clipboard watcher ignores its initial contents and only runs new blocks once", async () => {
  let text = "existing clipboard text";
  const executed: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    isEnabled: () => true,
    executeBlock: async (block) => {
      executed.push(block);
      return "started";
    },
    pollIntervalMs: 60_000,
  });

  try {
    await watcher.pollNow();
    assert.deepEqual(executed, []);

    text = readBlock;
    await watcher.pollNow();
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock]);

    text = writeBlock;
    await watcher.pollNow();
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock, writeBlock]);
  } finally {
    watcher.dispose();
  }
});

test("clipboard watcher retries deferred blocks and remembers started ones", async () => {
  let text = "";
  let attempts = 0;
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    isEnabled: () => true,
    executeBlock: async () => {
      attempts += 1;
      return attempts === 1 ? "deferred" : "started";
    },
    pollIntervalMs: 60_000,
  });

  try {
    await watcher.pollNow();
    text = readBlock;
    await watcher.pollNow();
    await watcher.pollNow();
    await watcher.pollNow();
    assert.equal(attempts, 2);
  } finally {
    watcher.dispose();
  }
});

test("clipboard watcher does not monitor while disabled", async () => {
  let enabled = false;
  let text = "";
  const executed: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    isEnabled: () => enabled,
    executeBlock: async (block) => {
      executed.push(block);
      return "started";
    },
    pollIntervalMs: 60_000,
  });

  try {
    text = readBlock;
    await watcher.pollNow();
    enabled = true;
    await watcher.pollNow();
    assert.deepEqual(executed, []);

    text = writeBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [writeBlock]);
  } finally {
    watcher.dispose();
  }
});
