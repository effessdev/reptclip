// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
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
 * Undo, redo, move and delete round trips, and the guard against overwriting later edits.
 * Split out of security-fixes.test.ts.
 *
 * The `vscode` module is faked so the real `writeBlock` code runs
 * against real files in temp directories.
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

async function exists(absPath: string): Promise<boolean> {
  return fs
    .access(absPath)
    .then(() => true)
    .catch(() => false);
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

// ---------------------------------------------------------------------------
// E3 [C4] - undo must not silently destroy edits made after the apply.
// ---------------------------------------------------------------------------

test("E3 undo asks before overwriting a file edited after the apply", async () => {
  const root = await makeRoot("reptclip-e3-");
  const file = await writeFile(root, "a.txt", "v1\n");
  const result = await applyDiffs(root, block("a.txt", "v1", "v2"));
  await fs.writeFile(file, "USER-EDIT-AFTER-APPLY\n", "utf8");

  await assert.rejects(
    () =>
      applySnapshot(root, result.checkpoint.files, "undo", {
        confirmConflict: async () => false,
      }),
    /changed since|conflict/i,
  );
  assert.equal(await fs.readFile(file, "utf8"), "USER-EDIT-AFTER-APPLY\n");

  await applySnapshot(root, result.checkpoint.files, "undo", {
    confirmConflict: async () => true,
  });
  assert.equal(await fs.readFile(file, "utf8"), "v1\n");
});

test("a delete re-reads the disk after the conflict confirmation", async () => {
  const root = await makeRoot("reptclip-delete-race-");
  const file = await writeFile(root, "new.txt", "foreign\n");

  await assert.rejects(
    () =>
      applySnapshot(
        root,
        [
          {
            relPath: "new.txt",
            before: undefined,
            after: "created\n",
            unsaved: true,
            diskAtFailure: "",
          },
        ],
        "undo",
        { confirmConflict: async () => true },
      ),
    /Nothing was applied/,
  );
  assert.equal(await fs.readFile(file, "utf8"), "foreign\n");
});

test("E3 matches against the editor buffer, not the stale disk copy", async () => {
  const root = await makeRoot("reptclip-e3b-");
  const file = await writeFile(root, "a.ts", "const a = 1;\n");
  const buffer = "const a = 1;\n// unsaved\n";

  const result = await applyDiffs(
    root,
    block("a.ts", "// unsaved", "// saved"),
    { bufferOverrides: new Map([[file, buffer]]) },
  );

  assert.equal(result.modified, 1);
  assert.equal(await fs.readFile(file, "utf8"), "const a = 1;\n// saved\n");
});

test("E3 undo uses the buffer when checking for later edits", async () => {
  const root = await makeRoot("reptclip-e3c-");
  const file = await writeFile(root, "a.txt", "v1\n");
  const result = await applyDiffs(root, block("a.txt", "v1", "v2"));
  const buffer = new Map([[file, "USER-EDIT-IN-BUFFER\n"]]);

  await assert.rejects(
    () =>
      applySnapshot(root, result.checkpoint.files, "undo", {
        bufferOverrides: buffer,
        confirmConflict: async () => false,
      }),
    /changed since|conflict/i,
  );
  assert.equal(await fs.readFile(file, "utf8"), "v2\n");

  await applySnapshot(root, result.checkpoint.files, "undo", {
    bufferOverrides: buffer,
    confirmConflict: async () => true,
  });
  assert.equal(await fs.readFile(file, "utf8"), "v1\n");
});

// ---------------------------------------------------------------------------
// E10 - legitimate flows must keep working after the fixes.
// ---------------------------------------------------------------------------

test("E10 exact, fuzzy, create, delete and a three-step undo/redo round trip", async () => {
  const root = await makeRoot("reptclip-e10-");
  const file = await writeFile(root, "src/counter.js", "let value = 1;\n");

  const first = await applyDiffs(
    root,
    block("src/counter.js", "let value = 1;", "let value = 2;"),
  );
  assert.equal(await fs.readFile(file, "utf8"), "let value = 2;\n");

  const fuzzyRoot = await makeRoot("reptclip-e10f-");
  const fuzzyFile = await writeFile(
    fuzzyRoot,
    "src/drift.js",
    "if (value) {\n    console.log(value);\n}\n",
  );
  const fuzzy = await applyDiffs(
    fuzzyRoot,
    [
      "src/drift.js",
      "<<<<<<< SEARCH",
      "if (value) {",
      "  console.log(value);",
      "}",
      "=======",
      'if (value) {\n  console.log("updated");\n}',
      ">>>>>>> REPLACE",
    ].join("\n"),
  );
  assert.equal(fuzzy.fuzzy, 1);
  assert.equal(
    await fs.readFile(fuzzyFile, "utf8"),
    'if (value) {\n  console.log("updated");\n}\n',
  );

  const created = await applyDiffs(root, block("notes.txt", "", "hello"));
  assert.equal(created.created, 1);
  assert.equal(
    await fs.readFile(path.join(root, "notes.txt"), "utf8"),
    "hello",
  );

  const emptied = await applyDiffs(root, block("notes.txt", "hello", ""));
  assert.equal(emptied.deleted, 0);
  assert.equal(await fs.readFile(path.join(root, "notes.txt"), "utf8"), "");

  await applySnapshot(root, first.checkpoint.files, "undo");
  assert.equal(await fs.readFile(file, "utf8"), "let value = 1;\n");
  await applySnapshot(root, first.checkpoint.files, "redo");
  assert.equal(await fs.readFile(file, "utf8"), "let value = 2;\n");
  await applySnapshot(root, first.checkpoint.files, "undo");
  assert.equal(await fs.readFile(file, "utf8"), "let value = 1;\n");
});

test("standalone move and delete operations apply and round-trip", async () => {
  const root = await makeRoot("reptclip-move-delete-");
  const source = await writeFile(root, "src/old.txt", "keep me\n");
  await writeFile(root, "src/remove.txt", "remove me\n");

  const moved = await applyDiffs(root, "src/old.txt\nto\nsrc/new.txt", {
    confirmDestructive: async () => true,
  });
  assert.equal(await exists(source), false);
  assert.equal(
    await fs.readFile(path.join(root, "src/new.txt"), "utf8"),
    "keep me\n",
  );
  assert.equal(moved.created, 1);
  assert.equal(moved.deleted, 1);

  await applySnapshot(root, moved.checkpoint.files, "undo");
  assert.equal(await exists(source), true);
  assert.equal(await exists(path.join(root, "src/new.txt")), false);

  const deleted = await applyDiffs(root, "src/remove.txt\ndelete", {
    confirmDestructive: async () => true,
  });
  assert.equal(await exists(path.join(root, "src/remove.txt")), false);
  assert.equal(deleted.deleted, 1);

  await applySnapshot(root, deleted.checkpoint.files, "undo");
  assert.equal(
    await fs.readFile(path.join(root, "src/remove.txt"), "utf8"),
    "remove me\n",
  );
});
