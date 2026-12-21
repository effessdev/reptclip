// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

// `moreContext` reaches the gitignore scanner, which imports `vscode` for the
// workspace folder; keep the same stub the other core tests use.
const originalLoad = (Module as any)._load;
const fakeVscode = {
  Uri: {
    file: (absPath: string) => ({
      fsPath: absPath,
      path: absPath,
      toString: () => absPath,
    }),
  },
  workspace: {
    async applyEdit() {
      return true;
    },
    async openTextDocument() {
      return undefined;
    },
  },
  window: {
    async showTextDocument() {
      return undefined;
    },
  },
};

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

test.after(() => {
  (Module as any)._load = originalLoad;
});

const { parseMoreContextCommands, moreContext } =
  require("./index") as typeof import("./index");
const { MAX_OUTLINE_SYMBOLS, outlineHash } =
  require("./outline") as typeof import("./outline");
const { rememberOutlineHash } =
  require("./outlineHashes") as typeof import("./outlineHashes");

const STALE_NOTE = "> NOTE: this file changed since its outline";
const FALLBACK_NOTE = "> No symbol outline is available for this file";

async function makeRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test("parses outline like cat, including quoted paths", () => {
  assert.deepEqual(parseMoreContextCommands('outline "my file.ts"'), [
    { kind: "outline", relPath: "my file.ts", line: 'outline "my file.ts"' },
  ]);
});

test("outline takes exactly one path", () => {
  assert.throws(
    () => parseMoreContextCommands("outline"),
    /outline takes exactly one file path/,
  );
  assert.throws(
    () => parseMoreContextCommands("outline a.ts b.ts"),
    /outline takes exactly one file path/,
  );
});

test("an unknown command names outline among the options", () => {
  assert.throws(
    () => parseMoreContextCommands("outlne a.ts"),
    /expected cat, outline, grep, read-lines, or ls/,
  );
});

test("outline refuses a file the project ignores", async () => {
  const root = await makeRoot("reptclip-outline-ignore-");
  await fs.writeFile(path.join(root, ".gitignore"), "secret.ts\n", "utf8");
  await fs.writeFile(path.join(root, "secret.ts"), "hidden\n", "utf8");

  await assert.rejects(
    () => moreContext(root, "outline secret.ts"),
    /Cannot run commands: secret\.ts/,
  );
});

test("outline refuses a path that is not there", async () => {
  const root = await makeRoot("reptclip-outline-missing-");

  await assert.rejects(
    () => moreContext(root, "outline missing.ts"),
    /Cannot run commands: missing\.ts \(not found\)/,
  );
});

test("outline renders the map, never the body", async () => {
  const root = await makeRoot("reptclip-outline-map-");
  await fs.writeFile(
    path.join(root, "a.ts"),
    `${"const body = 1;\n".repeat(50)}`,
    "utf8",
  );

  const result = await moreContext(root, "outline a.ts", {
    outlineProvider: async () => ({
      symbols: [
        { kind: "function", name: "beta", line: 20 },
        { kind: "Class", name: "Alpha", line: 1 },
        { kind: "method", name: "Alpha.run", line: 5 },
      ],
    }),
  });

  assert.equal(result.commandCount, 1);
  assert.deepEqual(result.attachedFiles, ["a.ts"]);
  assert.ok(result.markdown.startsWith("### outline a.ts\n\n```\n"));
  assert.ok(result.markdown.includes("class Alpha :1"));
  assert.ok(result.markdown.includes("method Alpha.run :5"));
  // Document order, not provider order.
  assert.ok(
    result.markdown.indexOf("Alpha :1") <
      result.markdown.indexOf("Alpha.run :5"),
  );
  assert.ok(
    result.markdown.indexOf("Alpha.run :5") <
      result.markdown.indexOf("beta :20"),
  );
  assert.ok(!result.markdown.includes("const body = 1;"));
});

test("outline falls back to just a note when no provider is configured", async () => {
  const root = await makeRoot("reptclip-outline-noprovider-");
  await fs.writeFile(path.join(root, "a.ts"), "const a = 1;\n", "utf8");

  const result = await moreContext(root, "outline a.ts");

  assert.ok(result.markdown.startsWith("### outline a.ts\n\n"));
  assert.ok(result.markdown.includes(FALLBACK_NOTE));
  assert.ok(!result.markdown.includes("const a = 1;"));
  assert.deepEqual(result.attachedFiles, ["a.ts"]);
});

test("outline falls back when the provider has no symbols", async () => {
  const root = await makeRoot("reptclip-outline-empty-");
  await fs.writeFile(path.join(root, "notes.txt"), "plain text\n", "utf8");

  const result = await moreContext(root, "outline notes.txt", {
    outlineProvider: async () => ({ symbols: [] }),
  });

  assert.ok(result.markdown.includes(FALLBACK_NOTE));
  assert.ok(!result.markdown.includes("plain text"));
});

test("a provider that throws is a missing map, not a failed block", async () => {
  const root = await makeRoot("reptclip-outline-throws-");
  await fs.writeFile(path.join(root, "a.ts"), "const a = 1;\n", "utf8");

  const result = await moreContext(root, "outline a.ts", {
    outlineProvider: async () => {
      throw new Error("language server crashed");
    },
  });

  assert.ok(result.markdown.includes(FALLBACK_NOTE));
  assert.ok(!result.markdown.includes("const a = 1;"));
});

test("outline does not ask the provider about a binary file", async () => {
  const root = await makeRoot("reptclip-outline-binary-");
  await fs.writeFile(
    path.join(root, "blob.bin"),
    Buffer.from([0x00, 0x01, 0x02]),
  );
  let calls = 0;

  const result = await moreContext(root, "outline blob.bin", {
    outlineProvider: async () => {
      calls += 1;
      return { symbols: [{ kind: "function", name: "ghost", line: 1 }] };
    },
  });

  assert.equal(calls, 0);
  assert.ok(result.markdown.includes("[File skipped: appears to be binary.]"));
  assert.ok(!result.markdown.includes(FALLBACK_NOTE));
});

test("an absurd symbol name and kind cannot grow the section", async () => {
  const root = await makeRoot("reptclip-outline-long-");
  await fs.writeFile(path.join(root, "a.ts"), "x\n", "utf8");

  const result = await moreContext(root, "outline a.ts", {
    outlineProvider: async () => ({
      symbols: [{ kind: "  Weird Kind ", name: "y".repeat(5000), line: 1 }],
    }),
  });

  assert.ok(result.markdown.includes(`weird-kind ${"y".repeat(200)}...`));
  assert.ok(
    result.markdown.length < 400,
    `section was ${result.markdown.length} bytes`,
  );
});

test("the map stops at the symbol cap and says how many are left", async () => {
  const root = await makeRoot("reptclip-outline-cap-");
  await fs.writeFile(path.join(root, "big.ts"), "x\n", "utf8");
  const symbols = Array.from({ length: MAX_OUTLINE_SYMBOLS + 7 }, (_, i) => ({
    kind: "function",
    name: `f${i}`,
    line: i + 1,
  }));

  const result = await moreContext(root, "outline big.ts", {
    outlineProvider: async () => ({ symbols }),
  });

  const shown = (result.markdown.match(/^function f/gm) ?? []).length;
  assert.equal(shown, MAX_OUTLINE_SYMBOLS);
  assert.ok(result.markdown.includes("... (7 more symbols)"));
});

test("an outline records a hash only when it rendered a map", async () => {
  const root = await makeRoot("reptclip-outline-hash-");
  await fs.writeFile(path.join(root, "a.ts"), "const a = 1;\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", { outlineHashes: hashes });
  assert.equal(hashes.size, 0, "a text fallback has no line numbers to guard");

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "variable", name: "a", line: 1 }],
    }),
  });
  assert.equal(hashes.size, 1);
});

test("a failed batch leaves no outline hash behind", async () => {
  const root = await makeRoot("reptclip-outline-failed-batch-");
  await fs.writeFile(path.join(root, "a.ts"), "one\ntwo\n", "utf8");
  const hashes = new Map<string, string>();

  // The outline renders first, then the grep hits its deadline and the whole
  // block fails: the map never reached the reader, so its fingerprint must not
  // survive to silence a later stale note.
  await assert.rejects(() =>
    moreContext(root, "outline a.ts\ngrep needle .", {
      grepTimeoutMs: 0,
      outlineHashes: hashes,
      outlineProvider: async () => ({
        symbols: [{ kind: "function", name: "two", line: 2 }],
      }),
    }),
  );

  assert.equal(hashes.size, 0);
});

test("an outline and a read-lines in one batch share the staged map", async () => {
  const root = await makeRoot("reptclip-outline-staged-");
  await fs.writeFile(path.join(root, "a.ts"), "one\ntwo\n", "utf8");
  const hashes = new Map<string, string>();

  // A hash that does not match the disk makes the reader's choice observable:
  // the note appears only if `read-lines` sees the hash the outline staged in
  // this same batch. Without it the section would be silent either way.
  const result = await moreContext(root, "outline a.ts\nread-lines a.ts 1 2", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "two", line: 2 }],
      hash: outlineHash("a different text"),
    }),
  });

  assert.ok(result.markdown.includes(STALE_NOTE));
  assert.equal(hashes.size, 1);
});

test("a concurrent caller's newer hash is not reverted", async () => {
  const root = await makeRoot("reptclip-outline-concurrent-");
  await fs.writeFile(path.join(root, "a.ts"), "one\ntwo\n", "utf8");
  const hashes = new Map<string, string>([["other.ts", "old"]]);

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => {
      // Another Execute click commits newer hashes for files this call never
      // touches, while this one is still rendering.
      hashes.set("other.ts", "new");
      hashes.set("third.ts", "newer");
      return { symbols: [{ kind: "function", name: "two", line: 2 }] };
    },
  });

  assert.equal(hashes.get("other.ts"), "new");
  assert.equal(hashes.get("third.ts"), "newer");
  assert.equal(
    hashes.size,
    3,
    "the outlined file is added, the others survive",
  );
});

test("a read-lines after the file changed carries a stale note", async () => {
  const root = await makeRoot("reptclip-outline-stale-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\nthree\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "two", line: 2 }],
    }),
  });
  // Same length, same line count: only the content moved.
  await fs.writeFile(file, "one\nTWO\nthree\n", "utf8");

  const result = await moreContext(root, "read-lines a.ts 1 3", {
    outlineHashes: hashes,
  });

  assert.ok(result.markdown.includes(STALE_NOTE));
  assert.ok(
    result.markdown.includes("TWO"),
    "the requested lines still arrive",
  );
  // The note sits between the heading and the fenced body.
  assert.ok(
    result.markdown.indexOf("### read-lines a.ts 1 3") <
      result.markdown.indexOf(STALE_NOTE),
  );
});

test("a read-lines of an unchanged file stays quiet", async () => {
  const root = await makeRoot("reptclip-outline-fresh-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\nthree\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "two", line: 2 }],
    }),
  });
  const result = await moreContext(root, "read-lines a.ts 2 2", {
    outlineHashes: hashes,
  });

  assert.ok(!result.markdown.includes(STALE_NOTE));
  assert.ok(result.markdown.includes("two"));
});

test("rewriting CRLF as LF does not look like a change", async () => {
  const root = await makeRoot("reptclip-outline-eol-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\r\ntwo\r\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "two", line: 2 }],
    }),
  });
  await fs.writeFile(file, "one\ntwo\n", "utf8");

  const result = await moreContext(root, "read-lines a.ts 1 2", {
    outlineHashes: hashes,
  });

  assert.ok(!result.markdown.includes(STALE_NOTE));
});

test("a read-lines without a prior outline has no note to show", async () => {
  const root = await makeRoot("reptclip-outline-nooutline-");
  await fs.writeFile(path.join(root, "a.ts"), "one\ntwo\n", "utf8");
  const hashes = new Map<string, string>();

  const result = await moreContext(root, "read-lines a.ts 1 2", {
    outlineHashes: hashes,
  });

  assert.ok(!result.markdown.includes(STALE_NOTE));
});

test("a cat after the file changed carries no stale note", async () => {
  const root = await makeRoot("reptclip-outline-cat-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "two", line: 2 }],
    }),
  });
  await fs.writeFile(file, "one\nTWO\n", "utf8");

  const result = await moreContext(root, "cat a.ts", { outlineHashes: hashes });

  assert.ok(!result.markdown.includes(STALE_NOTE));
});

test("a map made from unsaved text is stale against the file on disk", async () => {
  const root = await makeRoot("reptclip-outline-buffer-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    // The editor buffer had a line typed above; the disk does not. The map's
    // numbers describe the buffer, so a disk read must say so.
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "two", line: 3 }],
      hash: outlineHash("// typed\none\ntwo\n"),
    }),
  });

  const result = await moreContext(root, "read-lines a.ts 2 2", {
    outlineHashes: hashes,
  });

  assert.ok(result.markdown.includes(STALE_NOTE));
});

test("a provider that hands back malformed entries renders what it can", async () => {
  const root = await makeRoot("reptclip-outline-junk-");
  await fs.writeFile(path.join(root, "a.ts"), "x\n", "utf8");

  const result = await moreContext(root, "outline a.ts", {
    outlineHashes: new Map<string, string>(),
    outlineProvider: async () => ({
      symbols: [
        null,
        { kind: 42, name: "no-kind-label", line: undefined },
        { kind: "function", line: 3 },
        { kind: "function", name: "ok", line: 5 },
      ] as never,
    }),
  });

  assert.ok(result.markdown.includes("symbol no-kind-label :1"));
  assert.ok(result.markdown.includes("function (anonymous) :3"));
  assert.ok(result.markdown.includes("function ok :5"));
  assert.ok(!result.markdown.includes("null"));
});

test("a symbol name cannot inject a heading or close the fence", async () => {
  const root = await makeRoot("reptclip-outline-inject-");
  await fs.writeFile(path.join(root, "a.ts"), "x\n", "utf8");

  const result = await moreContext(root, "outline a.ts", {
    outlineProvider: async () => ({
      symbols: [
        {
          kind: "function",
          name: "evil\n## Injected heading\n```\nleak",
          line: 3,
        },
      ],
    }),
  });
  const markdown = result.markdown;

  assert.equal((markdown.match(/^#{2,3} /gm) ?? []).length, 1, markdown);
  const fenceLines = markdown
    .split("\n")
    .filter((line) => /^`{3,}$/.test(line));
  assert.equal(fenceLines.length, 2, markdown);
  assert.equal(
    fenceLines[0],
    "````",
    "the fence grows past the name's backticks",
  );
  const injected = markdown
    .split("\n")
    .find((line) => line.includes("Injected"));
  assert.ok(
    injected?.startsWith("function "),
    `the injected text must stay inside the symbol line, got: ${injected}`,
  );
});

test("a file that shrank below the outline's line reports a stale map", async () => {
  const root = await makeRoot("reptclip-outline-shrink-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(
    file,
    `${Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\n")}\n`,
    "utf8",
  );
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "deep", line: 15 }],
    }),
  });
  await fs.writeFile(file, "only-one-line\n", "utf8");

  const result = await moreContext(root, "read-lines a.ts 15 19", {
    outlineHashes: hashes,
  });

  assert.ok(result.markdown.includes(STALE_NOTE));
  assert.ok(result.markdown.startsWith("### read-lines a.ts 15 19"));
});

test("a line past the end is still refused when no outline was given", async () => {
  const root = await makeRoot("reptclip-outline-shrink-none-");
  await fs.writeFile(path.join(root, "a.ts"), "only-one-line\n", "utf8");

  await assert.rejects(
    () =>
      moreContext(root, "read-lines a.ts 15 19", {
        outlineHashes: new Map<string, string>(),
      }),
    /start_line 15 exceeds file's line count of 1/,
  );
});

test("a fresh map cannot turn a range past the end into a silent empty section", async () => {
  const root = await makeRoot("reptclip-outline-pastend-");
  const file = path.join(root, "a.ts");
  await fs.writeFile(file, "one\ntwo\nthree\n", "utf8");
  const hashes = new Map<string, string>();

  await moreContext(root, "outline a.ts", {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "function", name: "three", line: 3 }],
    }),
  });

  const result = await moreContext(root, "read-lines a.ts 99 120", {
    outlineHashes: hashes,
  });

  assert.ok(result.markdown.includes("this range starts past the end"));
  assert.ok(result.markdown.includes("which has 3 line(s)"));
});

test("a provider that never answers stops being called after the budget", async () => {
  const root = await makeRoot("reptclip-outline-dead-provider-");
  const commands: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await fs.writeFile(
      path.join(root, `f${i}.ts`),
      "export const x = 1;\n",
      "utf8",
    );
    commands.push(`outline f${i}.ts`);
  }

  let calls = 0;
  const result = await moreContext(root, commands.join("\n"), {
    outlineTimeoutMs: 20,
    outlineTimeoutBudget: 2,
    outlineProvider: () => {
      calls += 1;
      return new Promise(() => undefined);
    },
  });

  // Two timeouts are enough to call the server dead; the remaining three files
  // are read directly instead of waiting again.
  assert.equal(calls, 2);
  assert.equal(
    (result.markdown.match(/No symbol outline is available/g) ?? []).length,
    5,
  );
  assert.ok(!result.markdown.includes("export const x = 1;"));
});

test("a fast answer without symbols is not a timeout", async () => {
  const root = await makeRoot("reptclip-outline-fast-empty-");
  const commands: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await fs.writeFile(path.join(root, `f${i}.ts`), "x\n", "utf8");
    commands.push(`outline f${i}.ts`);
  }

  let calls = 0;
  const result = await moreContext(root, commands.join("\n"), {
    outlineTimeoutMs: 20,
    outlineTimeoutBudget: 2,
    outlineProvider: async () => {
      calls += 1;
      return undefined;
    },
  });

  // "This language has no server" is an answer, not a failure: every command
  // is asked once.
  assert.equal(calls, 5);
  assert.ok(result.markdown.includes("No symbol outline is available"));
});

test("a success clears the consecutive-timeout count", async () => {
  const root = await makeRoot("reptclip-outline-timeout-reset-");
  const commands: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await fs.writeFile(
      path.join(root, `f${i}.ts`),
      "export const x = 1;\n",
      "utf8",
    );
    commands.push(`outline f${i}.ts`);
  }

  let calls = 0;
  const result = await moreContext(root, commands.join("\n"), {
    outlineTimeoutMs: 20,
    outlineTimeoutBudget: 2,
    outlineProvider: () => {
      calls += 1;
      // Timeout, success, timeout, then successes. Without the reset the two
      // timeouts would be consecutive and the breaker would open at the third
      // file, so `calls` is what makes this test able to fail.
      if (calls === 1 || calls === 3) {
        return new Promise(() => undefined);
      }
      return Promise.resolve({
        symbols: [{ kind: "variable", name: "x", line: 1 }],
      });
    },
  });

  assert.equal(calls, 5);
  assert.equal(
    (result.markdown.match(/No symbol outline is available/g) ?? []).length,
    2,
  );
});

test("a slow but usable outline is not a timeout", async () => {
  const root = await makeRoot("reptclip-outline-slow-usable-");
  const commands: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    await fs.writeFile(
      path.join(root, `f${i}.ts`),
      "export const x = 1;\n",
      "utf8",
    );
    commands.push(`outline f${i}.ts`);
  }

  // The provider call runs before the race timer starts, so a healthy server
  // that spends longer than the cap synchronously still returns a map. Elapsed
  // time must not count that as a timeout: with budget 1 one slow answer would
  // otherwise hide the maps of every file after it.
  let calls = 0;
  const result = await moreContext(root, commands.join("\n"), {
    outlineTimeoutMs: 5,
    outlineTimeoutBudget: 1,
    outlineProvider: () => {
      calls += 1;
      const until = Date.now() + 25;
      while (Date.now() < until) {
        // synchronous work, like a language server waking up
      }
      return Promise.resolve({
        symbols: [{ kind: "variable", name: "x", line: 1 }],
      });
    },
  });

  assert.equal(calls, 3);
  assert.equal(
    (result.markdown.match(/No symbol outline is available/g) ?? []).length,
    0,
  );
  assert.equal((result.markdown.match(/^variable x :1$/gm) ?? []).length, 3);
});

test("re-outlining an unchanged file refreshes its age", async () => {
  const root = await makeRoot("reptclip-outline-refresh-");
  const keptPath = path.join(root, "kept.ts");
  const added = path.join(root, "added.ts");
  await fs.writeFile(keptPath, "x\n", "utf8");
  await fs.writeFile(added, "x\n", "utf8");
  // The map is keyed by the command's canonical path (the guard's realpath),
  // which can differ from the joined spelling on Windows.
  const kept = await fs.realpath(keptPath);

  const hashes = new Map<string, string>();
  // `kept` is the oldest entry. The rest are placeholders: only the paths the
  // batch outlines are read, so the other keys never need a file.
  rememberOutlineHash(hashes, kept, outlineHash("x\n"));
  for (let i = 0; i < 199; i += 1) {
    rememberOutlineHash(
      hashes,
      path.join(root, `old-${i}.ts`),
      outlineHash("x\n"),
    );
  }
  assert.equal(hashes.size, 200);

  const outlineProvider = async () => ({
    symbols: [{ kind: "variable", name: "x", line: 1 }],
  });

  // The content hash does not change, so only the order can keep `kept` alive.
  await moreContext(root, "outline kept.ts", {
    outlineHashes: hashes,
    outlineProvider,
  });
  await moreContext(root, "outline added.ts", {
    outlineHashes: hashes,
    outlineProvider,
  });

  assert.equal(hashes.size, 200);
  assert.equal(hashes.has(kept), true, "the just-outlined file was evicted");
});
