// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

// TODO: Remove the `applyWriteBlocks as applyDiffs` alias and update all `applyDiffs` calls in this file to `applyWriteBlocks`.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

/**
 * Case-only renames, directory targets and the size limit on diffs.
 * Split out of write-path.test.ts; the test bodies are unchanged.
 */

const originalLoad = (Module as any)._load;

const fakeVscode = {
  Uri: { file: (absPath: string) => ({ fsPath: absPath, path: absPath }) },
  Position: class {
    constructor(
      public line: number,
      public character: number,
    ) {}
  },
  Range: class {
    start: { line: number; character: number };
    end: { line: number; character: number };

    constructor(
      startLine: number,
      startCharacter: number,
      endLine: number,
      endCharacter: number,
    ) {
      this.start = { line: startLine, character: startCharacter };
      this.end = { line: endLine, character: endCharacter };
    }
  },
  WorkspaceEdit: class {
    operations: any[] = [];

    deleteFile(uri: { fsPath: string }) {
      this.operations.push(["deleteFile", uri]);
    }

    createFile(uri: { fsPath: string }) {
      this.operations.push(["createFile", uri]);
    }

    insert(uri: { fsPath: string }, position: unknown, text: string) {
      this.operations.push(["insert", uri, position, text]);
    }

    replace(uri: { fsPath: string }, range: unknown, text: string) {
      this.operations.push(["replace", uri, text]);
    }
  },
  workspace: {
    async applyEdit(edit: { operations: any[] }) {
      for (const operation of edit.operations) {
        const [kind, uri] = operation;
        const filePath = uri.fsPath;

        if (kind === "createFile") {
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, "", "utf8");
          continue;
        }

        if (kind === "deleteFile") {
          await fs.rm(filePath, { force: true });
          continue;
        }

        if (kind === "insert") {
          const existing = await fs.readFile(filePath, "utf8").catch(() => "");
          await fs.writeFile(filePath, existing + operation[3], "utf8");
          continue;
        }

        if (kind === "replace") {
          await fs.writeFile(filePath, operation[2], "utf8");
        }
      }
      return true;
    },
    async openTextDocument(uri: { fsPath: string }) {
      const content = await fs.readFile(uri.fsPath, "utf8").catch(() => "");
      return {
        uri,
        lineCount: content.split(/\r?\n/).length,
        save: async () => undefined,
      };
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

const { applyWriteBlocks: applyDiffs, applySnapshot } =
  require("./index") as typeof import("./index");

async function makeRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function writeFile(
  root: string,
  relPath: string,
  content: string,
): Promise<string> {
  const absPath = path.join(root, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, content, "utf8");
  return absPath;
}

function block(file: string, search: string, replace: string): string {
  return [
    file,
    "<<<<<<< SEARCH",
    search,
    "=======",
    replace,
    ">>>>>>> REPLACE",
  ].join("\n");
}

test("E25 applies the size limit to diffs but not to undo", async () => {
  const root = await makeRoot("reptclip-e25-");
  const file = await writeFile(root, "notes.txt", "v1\n");
  const applied = await applyDiffs(root, block("notes.txt", "v1", "v2"));
  assert.equal(await fs.readFile(file, "utf8"), "v2\n");

  // The file outgrows the edit limit after the checkpoint was recorded.
  await fs.writeFile(file, "v2\n" + "a".repeat(8 * 1024 * 1024), "utf8");
  await assert.rejects(
    () => applyDiffs(root, block("notes.txt", "v2", "v3")),
    /8 MB|limit/i,
  );

  await applySnapshot(root, applied.checkpoint.files, "undo", {
    confirmConflict: async () => true,
  });
  assert.equal(await fs.readFile(file, "utf8"), "v1\n");
});

// ---------------------------------------------------------------------------
// E16 - a case-only rename is a real operation on a case-insensitive volume,
// and the error must say so instead of claiming the paths are identical.
// ---------------------------------------------------------------------------
test("E16 reports a case-only rename instead of calling it the same path", async () => {
  const root = await makeRoot("reptclip-e16-");
  await writeFile(root, "foo.ts", "export const a = 1;\n");
  const caseInsensitive = await fs
    .stat(path.join(root, "FOO.TS"))
    .then(() => true)
    .catch(() => false);

  if (caseInsensitive) {
    await assert.rejects(() => applyDiffs(root, "foo.ts\nto\nFoo.ts"), /case/i);
    assert.equal(
      await fs.readFile(path.join(root, "foo.ts"), "utf8"),
      "export const a = 1;\n",
    );
    assert.deepEqual(await fs.readdir(root), ["foo.ts"]);
    return;
  }

  const result = await applyDiffs(root, "foo.ts\nto\nFoo.ts", {
    confirmDestructive: async () => true,
  });
  assert.equal(result.created, 1);
  assert.deepEqual(await fs.readdir(root), ["Foo.ts"]);
});

// ---------------------------------------------------------------------------
// E18 - an unreadable target is not an absent one.
// ---------------------------------------------------------------------------
test("E18 refuses a diff whose target is a directory", async () => {
  const root = await makeRoot("reptclip-e18-");
  await fs.mkdir(path.join(root, "docs"));

  // Assert the guard's own message, not just "some EISDIR": a fake workspace
  // edit would throw EISDIR too, which would make this test pass with the
  // guard removed.
  await assert.rejects(
    () => applyDiffs(root, block("docs", "", "x")),
    /it is a directory, not a file/i,
  );
  assert.equal((await fs.stat(path.join(root, "docs"))).isDirectory(), true);
});
