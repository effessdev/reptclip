import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ClipboardWatcher } from "./clipboardWatcher";

const readBlock = "block-type: read\ncat a.txt\n";
const writeBlock = "block-type: write\na.txt\ncreate\n";

test("clipboard watcher ignores its initial contents and clears each new block", async () => {
  let text = "existing clipboard text";
  const executed: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    clearClipboard: async () => {
      text = "";
    },
    executeBlock: async (block) => {
      executed.push(block);
    },
    pollIntervalMs: 60_000,
  });

  try {
    watcher.setRunning(true);
    await watcher.pollNow();
    assert.deepEqual(executed, []);
    assert.equal(text, "existing clipboard text");

    text = readBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock]);
    assert.equal(text, "");

    // Clipboard is now empty; another poll must not replay the block.
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock]);

    text = writeBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock, writeBlock]);
    assert.equal(text, "");
  } finally {
    watcher.dispose();
  }
});

test("clipboard watcher ignores non-block clipboard content", async () => {
  let text = "";
  const executed: string[] = [];
  const cleared: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    clearClipboard: async () => {
      cleared.push(text);
      text = "";
    },
    executeBlock: async (block) => {
      executed.push(block);
    },
    pollIntervalMs: 60_000,
  });

  try {
    watcher.setRunning(true);
    await watcher.pollNow();

    text = "just some text";
    await watcher.pollNow();
    assert.deepEqual(executed, []);
    assert.deepEqual(cleared, []);
  } finally {
    watcher.dispose();
  }
});

test("clipboard watcher executes a re-copied identical block after the clipboard was cleared", async () => {
  let text = "";
  const executed: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    clearClipboard: async () => {
      text = "";
    },
    executeBlock: async (block) => {
      executed.push(block);
    },
    pollIntervalMs: 60_000,
  });

  try {
    watcher.setRunning(true);
    await watcher.pollNow();

    text = readBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock]);

    // User copies the exact same block again.
    text = readBlock;
    await watcher.pollNow();
    assert.deepEqual(executed, [readBlock, readBlock]);
  } finally {
    watcher.dispose();
  }
});

test("clipboard watcher stops and ignores the clipboard contents present on restart", async () => {
  let text = "";
  const executed: string[] = [];
  const watcher = new ClipboardWatcher({
    readClipboard: async () => text,
    clearClipboard: async () => {
      text = "";
    },
    executeBlock: async (block) => {
      executed.push(block);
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
