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
    executeBlock: async (block) => {
      executed.push(block);
      return "started";
    },
    pollIntervalMs: 60_000,
  });

  try {
    watcher.setRunning(true);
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
    executeBlock: async () => {
      attempts += 1;
      return attempts === 1 ? "deferred" : "started";
    },
    pollIntervalMs: 60_000,
  });

  try {
    watcher.setRunning(true);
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

test("clipboard watcher stops and ignores the clipboard contents present on restart", async () => {
  let text = "";
  const executed: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    executeBlock: async (block) => {
      executed.push(block);
      return "started";
    },
    pollIntervalMs: 60_000,
  });

  try {
    text = readBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, []);

    watcher.setRunning(true);
    await watcher.pollNow();
    assert.deepEqual(executed, []);

    text = writeBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [writeBlock]);

    watcher.setRunning(false);
    text = readBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [writeBlock]);
  } finally {
    watcher.dispose();
  }
});
