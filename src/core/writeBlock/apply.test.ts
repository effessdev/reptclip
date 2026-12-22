// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

// TODO: Remove the `applyWriteBlocks as applyDiffs` alias and update all `applyDiffs` calls and test titles in this file to `applyWriteBlocks`.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

/**
 * applyDiffs matching rules and applySnapshot undo and redo.
 * Split out of core-behavior.test.ts; the test bodies are unchanged.
 */

const originalLoad = (Module as any)._load;

/** Documents handed out by the fake `openTextDocument`, oldest first. */
const openedDocuments: any[] = [];

/** When true, the fake document refuses to save (read-only disk). */
let saveFails = false;

test.beforeEach(() => {
  openedDocuments.length = 0;
  saveFails = false;
});

const fakeVscode = {
  Uri: {
    file: (absPath: string) => ({
      fsPath: absPath,
      path: absPath,
      toString: () => absPath,
    }),
  },
  Position: class {
    line: number;
    character: number;

    constructor(line: number, character: number) {
      this.line = line;
      this.character = character;
    }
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
    operations: any[];

    constructor() {
      this.operations = [];
    }

    deleteFile(uri: { fsPath: string }) {
      this.operations.push(["deleteFile", uri]);
    }

    createFile(uri: { fsPath: string }, options?: { overwrite?: boolean }) {
      this.operations.push(["createFile", uri, options]);
    }

    insert(uri: { fsPath: string }, position: any, text: string) {
      this.operations.push(["insert", uri, position, text]);
    }

    replace(uri: { fsPath: string }, range: any, text: string) {
      this.operations.push(["replace", uri, text]);
    }
  },
  workspace: {
    textDocuments: [] as any[],
    async applyEdit(edit: { operations: any[] }) {
      for (const operation of edit.operations) {
        const [kind, uri, ...rest] = operation;
        const filePath = uri.fsPath;

        if (kind === "createFile") {
          // Honour the production flags: a create without overwrite fails when
          // the path exists, and VS Code then refuses the whole edit.
          const [, , options] = operation;
          const exists = await fs.access(filePath).then(
            () => true,
            () => false,
          );
          if (exists && options?.overwrite !== true) {
            return false;
          }
          await fs.writeFile(filePath, "", "utf8");
          continue;
        }

        if (kind === "deleteFile") {
          await fs.rm(filePath, { force: true });
          continue;
        }

        if (kind === "insert") {
          const [, , , text] = operation;
          const existing = await fs.readFile(filePath, "utf8").catch(() => "");
          await fs.writeFile(filePath, existing + text, "utf8");
          continue;
        }

        if (kind === "replace") {
          const [, , text] = operation;
          await fs.writeFile(filePath, text, "utf8");
        }
      }
      return true;
    },
    async openTextDocument(uri: { fsPath: string }) {
      const content = await fs.readFile(uri.fsPath, "utf8").catch(() => "");
      // A real host returns the live document, so `version` moves when the user
      // types; tests bump it to simulate an edit in the last window.
      const document = {
        uri,
        lineCount: content.split(/\r?\n/).length,
        version: 1,
        save: async () => !saveFails,
      };
      openedDocuments.push(document);
      return document;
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

test("applyDiffs replaces an exact match without fuzzy fallback", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-exact-"));
  const filePath = path.join(rootDir, "src", "example.js");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "const value = 1;\n", "utf8");

  const diff = [
    "src/example.js",
    "<<<<<<< SEARCH",
    "const value = 1;",
    "=======",
    "const value = 2;",
    ">>>>>>> REPLACE",
  ].join("\n");

  const summary = await applyDiffs(rootDir, diff);

  assert.equal(summary.modified, 1);
  assert.equal(summary.fuzzy, 0);
  assert.equal(await fs.readFile(filePath, "utf8"), "const value = 2;\n");
});

test("applyDiffs still matches when indentation drifts within the SEARCH block", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-fuzzy-"));
  const filePath = path.join(rootDir, "src", "drift.js");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(
    filePath,
    "if (value) {\n    console.log(value);\n}\n",
    "utf8",
  );

  const diff = [
    "src/drift.js",
    "<<<<<<< SEARCH",
    "if (value) {",
    "  console.log(value);",
    "}",
    "=======",
    "if (value) {",
    '  console.log("updated");',
    "}",
    ">>>>>>> REPLACE",
  ].join("\n");

  const summary = await applyDiffs(rootDir, diff);

  assert.equal(summary.fuzzy, 1);
  assert.equal(
    await fs.readFile(filePath, "utf8"),
    'if (value) {\n  console.log("updated");\n}\n',
  );
});

test("applyDiffs normalizes CRLF files when the diff uses LF line endings", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-crlf-"));
  const filePath = path.join(rootDir, "src", "newline.js");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "alpha\r\nbeta\r\n", "utf8");

  const diff = [
    "src/newline.js",
    "<<<<<<< SEARCH",
    "alpha",
    "beta",
    "=======",
    "alpha",
    "gamma",
    ">>>>>>> REPLACE",
  ].join("\n");

  const summary = await applyDiffs(rootDir, diff);

  assert.equal(summary.modified, 1);
  assert.equal(await fs.readFile(filePath, "utf8"), "alpha\r\ngamma\r\n");
});

test("applyDiffs throws instead of applying an ambiguous SEARCH match", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-ambiguous-"),
  );
  const filePath = path.join(rootDir, "src", "ambiguous.js");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "alpha\nvalue\nalpha\nvalue\n", "utf8");

  const diff = [
    "src/ambiguous.js",
    "<<<<<<< SEARCH",
    "alpha",
    "value",
    "=======",
    "alpha",
    "updated",
    ">>>>>>> REPLACE",
  ].join("\n");

  await assert.rejects(
    () => applyDiffs(rootDir, diff),
    /matches multiple locations/i,
  );
  assert.equal(
    await fs.readFile(filePath, "utf8"),
    "alpha\nvalue\nalpha\nvalue\n",
  );
});

test("applySnapshot undoes and redoes a modified file checkpoint", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-undo-"));
  const filePath = path.join(rootDir, "src", "counter.js");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "let value = 1;\n", "utf8");

  const diff = [
    "src/counter.js",
    "<<<<<<< SEARCH",
    "let value = 1;",
    "=======",
    "let value = 2;",
    ">>>>>>> REPLACE",
  ].join("\n");

  const result = await applyDiffs(rootDir, diff);
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 2;\n");

  const undoSummary = await applySnapshot(
    rootDir,
    result.checkpoint.files,
    "undo",
  );
  assert.deepEqual(undoSummary, {
    modified: 1,
    created: 0,
    deleted: 0,
    fuzzy: 0,
  });
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 1;\n");

  const redoSummary = await applySnapshot(
    rootDir,
    result.checkpoint.files,
    "redo",
  );
  assert.deepEqual(redoSummary, {
    modified: 1,
    created: 0,
    deleted: 0,
    fuzzy: 0,
  });
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 2;\n");
});

test("applySnapshot supports chained undo/redo across multiple checkpoints", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-stack-"));
  const filePath = path.join(rootDir, "src", "counter.js");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "let value = 1;\n", "utf8");

  const firstDiff = [
    "src/counter.js",
    "<<<<<<< SEARCH",
    "let value = 1;",
    "=======",
    "let value = 2;",
    ">>>>>>> REPLACE",
  ].join("\n");

  const secondDiff = [
    "src/counter.js",
    "<<<<<<< SEARCH",
    "let value = 2;",
    "=======",
    "let value = 3;",
    ">>>>>>> REPLACE",
  ].join("\n");

  const firstResult = await applyDiffs(rootDir, firstDiff);
  const secondResult = await applyDiffs(rootDir, secondDiff);
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 3;\n");

  await applySnapshot(rootDir, secondResult.checkpoint.files, "undo");
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 2;\n");

  await applySnapshot(rootDir, firstResult.checkpoint.files, "undo");
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 1;\n");

  await applySnapshot(rootDir, firstResult.checkpoint.files, "redo");
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 2;\n");

  await applySnapshot(rootDir, secondResult.checkpoint.files, "redo");
  assert.equal(await fs.readFile(filePath, "utf8"), "let value = 3;\n");
});

test("applySnapshot undoes and redoes a newly created file checkpoint", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-create-"));
  const filePath = path.join(rootDir, "notes.txt");

  const diff = [
    "notes.txt",
    "<<<<<<< SEARCH",
    "=======",
    "hello from reptclip",
    ">>>>>>> REPLACE",
  ].join("\n");

  const result = await applyDiffs(rootDir, diff);
  assert.equal(await fs.readFile(filePath, "utf8"), "hello from reptclip");

  const undoSummary = await applySnapshot(
    rootDir,
    result.checkpoint.files,
    "undo",
  );
  assert.deepEqual(undoSummary, {
    modified: 0,
    created: 0,
    deleted: 1,
    fuzzy: 0,
  });
  assert.equal(
    await fs
      .access(filePath)
      .then(() => true)
      .catch(() => false),
    false,
  );

  const redoSummary = await applySnapshot(
    rootDir,
    result.checkpoint.files,
    "redo",
  );
  assert.deepEqual(redoSummary, {
    modified: 0,
    created: 1,
    deleted: 0,
    fuzzy: 0,
  });
  assert.equal(await fs.readFile(filePath, "utf8"), "hello from reptclip");
});

test("a delete without a confirmation hook is refused and nothing changes", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-del-"));
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");

  await assert.rejects(
    () => applyDiffs(rootDir, "a.txt\ndelete\n"),
    /Destructive file operations require confirmation: delete a\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(filePath, "utf8"), "keep\n");
});

test("declining the confirmation cancels the whole diff", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-del-no-"));
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");
  const seen: unknown[] = [];

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\ndelete\n", {
        confirmDestructive: async (operations) => {
          seen.push(...operations);
          return false;
        },
      }),
    /Cancelled: delete a\.txt\. Nothing was applied\./,
  );
  assert.deepEqual(seen, [{ kind: "delete", path: "a.txt" }]);
  assert.equal(await fs.readFile(filePath, "utf8"), "keep\n");
});

test("a file deleted and then created again in one block is replaced", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-recreate-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "old\n", "utf8");
  const seen: unknown[] = [];
  const diff = [
    "a.txt",
    "delete",
    "",
    "a.txt",
    "<<<<<<< SEARCH",
    "=======",
    "new",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");

  const summary = await applyDiffs(rootDir, diff, {
    confirmDestructive: async (operations) => {
      seen.push(...operations);
      return true;
    },
  });

  assert.deepEqual(seen, [{ kind: "delete", path: "a.txt" }]);
  assert.equal(await fs.readFile(path.join(rootDir, "a.txt"), "utf8"), "new");
  assert.equal(summary.modified, 1);
  assert.equal(summary.created, 0);
  assert.equal(summary.deleted, 0);
  // Undo restores the original content.
  assert.equal(summary.checkpoint.files[0].before, "old\n");
  assert.equal(summary.checkpoint.files[0].after, "new");
});

test("editing a deleted file with a non-empty SEARCH is still refused", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-del-edit-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "old\n", "utf8");
  const diff = [
    "a.txt",
    "delete",
    "",
    "a.txt",
    "<<<<<<< SEARCH",
    "old",
    "=======",
    "new",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");

  await assert.rejects(
    () => applyDiffs(rootDir, diff, { confirmDestructive: async () => true }),
    /after it was deleted/,
  );
  assert.equal(await fs.readFile(path.join(rootDir, "a.txt"), "utf8"), "old\n");
});

test("applyDiffs does not create project state storage as a side effect", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-state-ign-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");

  const summary = await applyDiffs(
    rootDir,
    "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
  );

  assert.equal(summary.modified, 1);
  assert.equal(summary.created, 0);
  assert.deepEqual(
    summary.checkpoint.files.map((file) => file.relPath),
    ["a.txt"],
  );
  assert.equal(
    await fs.access(path.join(rootDir, ".reptclip")).then(
      () => true,
      () => false,
    ),
    false,
  );
  assert.equal(
    await fs.access(path.join(rootDir, ".gitignore")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("applyDiffs does not recreate a .gitignore deleted by the block", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-state-del-"),
  );
  await fs.writeFile(path.join(rootDir, ".gitignore"), "x\n", "utf8");

  await applyDiffs(rootDir, ".gitignore\ndelete\n", {
    confirmGitignoreEdits: async () => true,
  });

  assert.equal(
    await fs.access(path.join(rootDir, ".gitignore")).then(
      () => true,
      () => false,
    ),
    false,
  );
  assert.equal(
    await fs.access(path.join(rootDir, ".reptclip")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("confirming applies a delete and a move and lists both", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-del-yes-"));
  await fs.writeFile(path.join(rootDir, "a.txt"), "delete me\n", "utf8");
  await fs.writeFile(path.join(rootDir, "b.txt"), "move me\n", "utf8");
  const seen: unknown[] = [];

  const summary = await applyDiffs(
    rootDir,
    "a.txt\ndelete\n\nb.txt\nto\nc.txt\n",
    {
      confirmDestructive: async (operations) => {
        seen.push(...operations);
        return true;
      },
    },
  );

  assert.deepEqual(seen, [
    { kind: "delete", path: "a.txt" },
    { kind: "move", path: "b.txt", destination: "c.txt" },
  ]);
  assert.equal(summary.deleted, 2);
  assert.equal(summary.created, 1);
  assert.equal(
    await fs.access(path.join(rootDir, "a.txt")).then(
      () => true,
      () => false,
    ),
    false,
  );
  assert.equal(
    await fs.access(path.join(rootDir, "b.txt")).then(
      () => true,
      () => false,
    ),
    false,
  );
  assert.equal(
    await fs.readFile(path.join(rootDir, "c.txt"), "utf8"),
    "move me\n",
  );
});

test("a protection file is asked through confirmGitignoreEdits only", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-del-gi-"));
  const gitignore = path.join(rootDir, ".gitignore");
  await fs.writeFile(gitignore, ".env\n", "utf8");
  let destructiveCalls = 0;

  await applyDiffs(rootDir, ".gitignore\ndelete\n", {
    confirmGitignoreEdits: async () => true,
    confirmDestructive: async () => {
      destructiveCalls += 1;
      return true;
    },
  });

  assert.equal(destructiveCalls, 0);
  assert.equal(
    await fs.access(gitignore).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("a file changed while the confirmation is open is not deleted", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-del-race-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\ndelete\n", {
        confirmDestructive: async () => {
          await fs.writeFile(filePath, "changed while you looked\n", "utf8");
          return true;
        },
      }),
    /Files changed while the confirmation was open: delete a\.txt\. Nothing was applied\./,
  );
  assert.equal(
    await fs.readFile(filePath, "utf8"),
    "changed while you looked\n",
  );
});

test("a move destination created during the confirmation cancels the move", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-move-race-"),
  );
  const source = path.join(rootDir, "a.txt");
  const destination = path.join(rootDir, "b.txt");
  await fs.writeFile(source, "move me\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\nto\nb.txt\n", {
        confirmDestructive: async () => {
          await fs.writeFile(destination, "mine\n", "utf8");
          return true;
        },
      }),
    /Files changed while the confirmation was open: move a\.txt -> b\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(source, "utf8"), "move me\n");
  assert.equal(await fs.readFile(destination, "utf8"), "mine\n");
});

test("a file that appears where a create will write is not overwritten", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-create-race-"),
  );
  const gone = path.join(rootDir, "gone.txt");
  const notes = path.join(rootDir, "notes.txt");
  await fs.writeFile(gone, "bye\n", "utf8");

  const diff =
    "gone.txt\ndelete\n\n" +
    "notes.txt\n<<<<<<< SEARCH\n=======\nfrom the diff\n>>>>>>> REPLACE\n";

  await assert.rejects(
    () =>
      applyDiffs(rootDir, diff, {
        confirmDestructive: async () => {
          await fs.writeFile(notes, "USER DATA", "utf8");
          return true;
        },
      }),
    /Files changed while the diff was being prepared: notes\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(notes, "utf8"), "USER DATA");
  assert.equal(await fs.readFile(gone, "utf8"), "bye\n");
});

test("a file edited during the confirmation is not replaced with a stale plan", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-replace-race-"),
  );
  const gone = path.join(rootDir, "gone.txt");
  const live = path.join(rootDir, "live.txt");
  await fs.writeFile(gone, "bye\n", "utf8");
  await fs.writeFile(live, "one\ntwo\n", "utf8");

  const diff =
    "gone.txt\ndelete\n\n" +
    "live.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n";

  await assert.rejects(
    () =>
      applyDiffs(rootDir, diff, {
        confirmDestructive: async () => {
          await fs.appendFile(live, "USER EDIT\n", "utf8");
          return true;
        },
      }),
    /Files changed while the diff was being prepared: live\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(live, "utf8"), "one\ntwo\nUSER EDIT\n");
  assert.equal(await fs.readFile(gone, "utf8"), "bye\n");
});

test("a path that changes at the last check is refused", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-last-race-"),
  );
  const source = path.join(rootDir, "a.txt");
  const destination = path.join(rootDir, "b.txt");
  await fs.writeFile(source, "move me\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\nto\nb.txt\n", {
        confirmDestructive: async () => true,
        assertBuffersCurrent: () => {
          writeFileSync(destination, "late\n", "utf8");
        },
      }),
    /Files changed while the diff was being prepared: b\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(source, "utf8"), "move me\n");
  assert.equal(await fs.readFile(destination, "utf8"), "late\n");
});

test("a target edited after the last disk check is refused", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-version-race-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "one\n", "utf8");
  let bumps = 0;

  // The buffer was clean when the dirty check ran, so only the document version
  // can reveal a keystroke that lands in the window before the workspace edit.
  // The hook runs twice: before the document is opened and just after it, so
  // only the second call has a document to move.
  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
        {
          assertBuffersCurrent: () => {
            const document = openedDocuments.at(-1);
            if (document !== undefined) {
              document.version += 1;
              bumps += 1;
            }
          },
        },
      ),
    /Files changed while the diff was being prepared: a\.txt\. Nothing was applied\./,
  );
  assert.ok(bumps > 0, "the target must have been opened for the edit");
  assert.equal(await fs.readFile(filePath, "utf8"), "one\n");
});

test("a file that appears at the last moment is not overwritten", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-late-create-"),
  );
  const filePath = path.join(rootDir, "new.txt");
  let attempts = 0;

  // The plan says "create", the disk check sees no file, and then another tool
  // creates it before the workspace edit runs: the create must fail, not
  // replace content the checkpoint could not restore.
  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "new.txt\n<<<<<<< SEARCH\n=======\nfrom the diff\n>>>>>>> REPLACE\n",
        {
          assertBuffersCurrent: () => {
            // The hook runs twice: before the plans are committed and again
            // just before the edit. Create the file in the second window, the
            // one the re-read cannot see.
            attempts += 1;
            if (attempts === 2) {
              writeFileSync(filePath, "someone else's\n", "utf8");
            }
          },
        },
      ),
    /Files changed while the diff was being prepared: new\.txt\. Nothing was applied\./,
  );
  assert.equal(await fs.readFile(filePath, "utf8"), "someone else's\n");
});

test("a refused save is reported as partial, not as applied", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-save-fails-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "one\n", "utf8");
  saveFails = true;

  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
      ),
    /applied the edit but could not save.*Some files may have changed/,
  );
});

test("a late create does not take a modify with it", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-late-mixed-"),
  );
  const file = path.join(rootDir, "a.txt");
  const created = path.join(rootDir, "new.txt");
  await fs.writeFile(file, "one\n", "utf8");
  let attempts = 0;

  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n\n" +
          "new.txt\n<<<<<<< SEARCH\n=======\nfrom the diff\n>>>>>>> REPLACE\n",
        {
          assertBuffersCurrent: () => {
            attempts += 1;
            if (attempts === 2) {
              writeFileSync(created, "foreign\n", "utf8");
            }
          },
        },
      ),
    /Files changed while the diff was being prepared: new\.txt\. Nothing was applied\./,
  );
  assert.equal(
    await fs.readFile(file, "utf8"),
    "one\n",
    "the modify did not run",
  );
  assert.equal(await fs.readFile(created, "utf8"), "foreign\n");
});

test("a move out of a protection file reports the move to the ignore dialog", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-move-prot-"),
  );
  await fs.writeFile(path.join(rootDir, ".gitignore"), ".env\n", "utf8");
  let moves: Array<{ from: string; to: string }> | undefined;

  await applyDiffs(rootDir, ".gitignore\nto\nnotes.txt\n", {
    confirmGitignoreEdits: async (_paths, moved) => {
      moves = moved;
      return true;
    },
  });

  assert.deepEqual(moves, [{ from: ".gitignore", to: "notes.txt" }]);
});

test("a hard link to a protection file is asked once", async (t) => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-alias-gi-"),
  );
  const gitignore = path.join(rootDir, ".gitignore");
  const alias = path.join(rootDir, "ignore-mirror");
  await fs.writeFile(gitignore, ".env\n", "utf8");
  try {
    await fs.link(gitignore, alias);
  } catch {
    t.skip("this filesystem does not support hard links");
    return;
  }

  let gitignoreCalls = 0;
  let destructiveCalls = 0;
  await applyDiffs(rootDir, "ignore-mirror\ndelete\n", {
    confirmGitignoreEdits: async () => {
      gitignoreCalls += 1;
      return true;
    },
    confirmDestructive: async () => {
      destructiveCalls += 1;
      return true;
    },
  });

  assert.equal(gitignoreCalls, 1);
  assert.equal(destructiveCalls, 0);
  assert.equal(
    await fs.access(alias).then(
      () => true,
      () => false,
    ),
    false,
  );
  // Deleting one name of a hard link leaves the protection file itself.
  assert.equal(await fs.readFile(gitignore, "utf8"), ".env\n");
});

function dirtyDocument(absPath: string, text: string) {
  return {
    uri: {
      scheme: "file",
      fsPath: absPath,
      toString: () => `file://${absPath.replace(/\\/g, "/")}`,
    },
    isDirty: true,
    getText: () => text,
  };
}

test("a document opened and edited after planning is not overwritten", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-dirty-open-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  fakeVscode.workspace.textDocuments = [
    dirtyDocument(file, "one\nunsaved line\n"),
  ];
  try {
    await assert.rejects(
      () =>
        applyDiffs(
          rootDir,
          "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
        ),
      /Documents have unsaved changes that are not part of this operation: a\.txt\. Nothing was applied\./,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "one\n");
});

test("a dirty document whose text matches the plan does not block", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-dirty-same-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  fakeVscode.workspace.textDocuments = [dirtyDocument(file, "one\n")];
  try {
    await applyDiffs(
      rootDir,
      "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "ONE\n");
});

test("a dirty document blocks deleting that file", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-dirty-del-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "keep\n", "utf8");

  fakeVscode.workspace.textDocuments = [dirtyDocument(file, "keep\nunsaved\n")];
  try {
    await assert.rejects(
      () =>
        applyDiffs(rootDir, "a.txt\ndelete\n", {
          confirmDestructive: async () => true,
        }),
      /Documents have unsaved changes that are not part of this operation: a\.txt\. Nothing was applied\./,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "keep\n");
});

test("a dirty document for another file does not block the apply", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-dirty-other-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");
  await fs.writeFile(path.join(rootDir, "b.txt"), "two\n", "utf8");

  fakeVscode.workspace.textDocuments = [
    dirtyDocument(path.join(rootDir, "b.txt"), "two\nunsaved\n"),
  ];
  try {
    await applyDiffs(
      rootDir,
      "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(path.join(rootDir, "a.txt"), "utf8"), "ONE\n");
});

test("a clean document with a normalized line ending does not block", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-clean-doc-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\r\n", "utf8");

  // A clean document is not an unsaved edit, even though VS Code may present
  // its text with normalized line endings.
  fakeVscode.workspace.textDocuments = [
    {
      uri: {
        scheme: "file",
        fsPath: file,
        toString: () => `file://${file.replace(/\\/g, "/")}`,
      },
      isDirty: false,
      getText: () => "one\n",
    },
  ];
  try {
    await applyDiffs(
      rootDir,
      "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "ONE\r\n");
});

test("a document open under a different casing is still guarded", async (t) => {
  if (process.platform !== "win32" && process.platform !== "darwin") {
    t.skip("case-insensitive filesystem only");
    return;
  }
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-case-doc-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");
  const upper = path.join(rootDir, "A.TXT");

  fakeVscode.workspace.textDocuments = [dirtyDocument(upper, "one\nunsaved\n")];
  try {
    await assert.rejects(
      () =>
        applyDiffs(
          rootDir,
          "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
        ),
      /Documents have unsaved changes that are not part of this operation: a\.txt\. Nothing was applied\./,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "one\n");
});

test("a non-file document does not block", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-untitled-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  fakeVscode.workspace.textDocuments = [
    {
      uri: { scheme: "untitled", fsPath: file, toString: () => "untitled:1" },
      isDirty: true,
      getText: () => "one\nunsaved\n",
    },
  ];
  try {
    await applyDiffs(
      rootDir,
      "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "ONE\n");
});

test("undo refuses a document edited after the checkpoint", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-dirty-undo-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  const applied = await applyDiffs(
    rootDir,
    "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
  );
  fakeVscode.workspace.textDocuments = [dirtyDocument(file, "ONE\nunsaved\n")];
  try {
    await assert.rejects(
      () => applySnapshot(rootDir, applied.checkpoint.files, "undo"),
      /Documents have unsaved changes that are not part of this operation: a\.txt\. Nothing was applied\./,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "ONE\n");
});

test("a document open through a link is still guarded", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-linkdoc-"));
  const real = path.join(base, "real");
  const link = path.join(base, "link");
  await fs.mkdir(real);
  try {
    await fs.symlink(
      real,
      link,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch {
    t.skip("this filesystem does not allow directory links");
    await fs.rm(base, { recursive: true, force: true });
    return;
  }

  const file = path.join(real, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");
  fakeVscode.workspace.textDocuments = [
    dirtyDocument(path.join(link, "a.txt"), "one\nunsaved\n"),
  ];
  try {
    // The diff names the real path; the document is open through the link.
    await assert.rejects(
      () =>
        applyDiffs(
          base,
          "real/a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
        ),
      /Documents have unsaved changes that are not part of this operation: real\/a\.txt\. Nothing was applied\./,
    );
    assert.equal(await fs.readFile(file, "utf8"), "one\n");
  } finally {
    fakeVscode.workspace.textDocuments = [];
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("every document for the same path is checked on any platform", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-samepath-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  fakeVscode.workspace.textDocuments = [
    dirtyDocument(file, "one\n"),
    dirtyDocument(file, "one\nunsaved elsewhere\n"),
  ];
  try {
    await assert.rejects(
      () =>
        applyDiffs(
          rootDir,
          "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
        ),
      /Documents have unsaved changes that are not part of this operation: a\.txt\. Nothing was applied\./,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "one\n");
});

test("every document for the same file is checked, not just the first", async (t) => {
  if (process.platform !== "win32" && process.platform !== "darwin") {
    t.skip("needs a case-insensitive filesystem");
    return;
  }
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-multidoc-"),
  );
  const file = path.join(rootDir, "a.txt");
  await fs.writeFile(file, "one\n", "utf8");

  fakeVscode.workspace.textDocuments = [
    dirtyDocument(file, "one\n"),
    dirtyDocument(path.join(rootDir, "A.TXT"), "one\nunsaved elsewhere\n"),
  ];
  try {
    await assert.rejects(
      () =>
        applyDiffs(
          rootDir,
          "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
        ),
      /Documents have unsaved changes that are not part of this operation: a\.txt\. Nothing was applied\./,
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "one\n");
});

test("a different file that differs only by case is not treated as the same file", async (t) => {
  if (process.platform === "win32" || process.platform === "darwin") {
    t.skip("needs a case-sensitive filesystem");
    return;
  }
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-casefiles-"),
  );
  const file = path.join(rootDir, "a.txt");
  const other = path.join(rootDir, "A.TXT");
  await fs.writeFile(file, "one\n", "utf8");
  await fs.writeFile(other, "other\n", "utf8");

  fakeVscode.workspace.textDocuments = [
    dirtyDocument(other, "other\nunsaved\n"),
  ];
  try {
    await applyDiffs(
      rootDir,
      "a.txt\n<<<<<<< SEARCH\none\n=======\nONE\n>>>>>>> REPLACE\n",
    );
  } finally {
    fakeVscode.workspace.textDocuments = [];
  }
  assert.equal(await fs.readFile(file, "utf8"), "ONE\n");
  assert.equal(await fs.readFile(other, "utf8"), "other\n");
});

test("cancelling the preview leaves every file unchanged", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-prev-no-"));
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "one\n", "utf8");
  let seen: { changes: Array<{ relPath: string }> } | undefined;

  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
        {
          shouldPreview: () => true,
          preview: async (request) => {
            seen = request;
            return "cancel";
          },
        },
      ),
    /Cancelled: nothing was applied\./,
  );

  assert.equal(seen?.changes.length, 1);
  assert.equal(seen?.changes[0].relPath, "a.txt");
  assert.equal(await fs.readFile(filePath, "utf8"), "one\n");
});

test("approving the preview applies the change", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-yes-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "one\n", "utf8");

  const summary = await applyDiffs(
    rootDir,
    "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
    {
      shouldPreview: () => true,
      preview: async () => "apply",
    },
  );

  assert.equal(summary.modified, 1);
  assert.equal(await fs.readFile(filePath, "utf8"), "two\n");
});

test("a protected delete reaches the preview even though the dialog filters it", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-prot-"),
  );
  await fs.writeFile(path.join(rootDir, ".gitignore"), ".env\n", "utf8");
  let seen: { destructive: unknown[] } | undefined;
  let destructiveDialogs = 0;

  await applyDiffs(rootDir, ".gitignore\ndelete\n", {
    shouldPreview: (request) => {
      seen = request;
      return true;
    },
    preview: async () => "apply",
    confirmGitignoreEdits: async () => true,
    confirmDestructive: async () => {
      destructiveDialogs += 1;
      return true;
    },
  });

  // The protection file is the operation being reviewed, so `auto` must see it
  // as destructive and show the diff; the ordinary dialog still filters it out,
  // because the ignore dialog is the only ask for that file.
  assert.deepEqual(seen?.destructive, [{ kind: "delete", path: ".gitignore" }]);
  assert.equal(destructiveDialogs, 0);
  assert.equal(
    await fs.access(path.join(rootDir, ".gitignore")).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("the preview is skipped when the host policy declines it", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-skip-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");
  let previewCalls = 0;

  await applyDiffs(
    rootDir,
    "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
    {
      shouldPreview: () => false,
      preview: async () => {
        previewCalls += 1;
        return "cancel";
      },
    },
  );

  assert.equal(previewCalls, 0);
});

test("the preview request carries the fuzzy count", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-fuzzy-"),
  );
  await fs.writeFile(
    path.join(rootDir, "a.js"),
    "if (value) {\n    run(value);\n}\n",
    "utf8",
  );
  let fuzzy: number | undefined;

  await applyDiffs(
    rootDir,
    "a.js\n<<<<<<< SEARCH\nif (value) {\nrun(value);\n}\n=======\nif (value) {\n    stop(value);\n}\n>>>>>>> REPLACE\n",
    {
      shouldPreview: (request) => {
        fuzzy = request.fuzzy;
        return false;
      },
      preview: async () => "apply",
    },
  );

  assert.equal(fuzzy, 1);
});

test("a no-op block is not offered to the preview", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-noop-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "same\n", "utf8");
  let changes: number | undefined;

  await applyDiffs(
    rootDir,
    "a.txt\n<<<<<<< SEARCH\nsame\n=======\nsame\n>>>>>>> REPLACE\n",
    {
      shouldPreview: (request) => {
        changes = request.changes.length;
        return false;
      },
      preview: async () => "apply",
    },
  );

  assert.equal(changes, 0);
});

test("a destructive preview still asks before deleting", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-del-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");
  let previews = 0;
  const seen: unknown[] = [];

  const summary = await applyDiffs(rootDir, "a.txt\ndelete\n", {
    confirmDestructive: async (operations) => {
      seen.push(...operations);
      return true;
    },
    shouldPreview: () => true,
    preview: async (request) => {
      previews += 1;
      assert.deepEqual(request.destructive, [
        { kind: "delete", path: "a.txt" },
      ]);
      return "apply";
    },
  });

  assert.equal(previews, 1);
  assert.deepEqual(seen, [{ kind: "delete", path: "a.txt" }]);
  assert.equal(summary.deleted, 1);
  assert.equal(
    await fs.access(filePath).then(
      () => true,
      () => false,
    ),
    false,
  );
});

test("declining the destructive dialog after a preview deletes nothing", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-del-decline-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\ndelete\n", {
        shouldPreview: () => true,
        preview: async () => "apply",
        confirmDestructive: async () => false,
      }),
    /Cancelled: delete a\.txt\. Nothing was applied\./,
  );

  assert.equal(await fs.readFile(filePath, "utf8"), "keep\n");
});

test("the preview runs before the destructive confirmation", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-del-order-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "keep\n", "utf8");
  const order: string[] = [];

  await applyDiffs(rootDir, "a.txt\ndelete\n", {
    shouldPreview: () => true,
    preview: async () => {
      order.push("preview");
      return "apply";
    },
    confirmDestructive: async () => {
      order.push("dialog");
      return true;
    },
  });

  assert.deepEqual(order, ["preview", "dialog"]);
});

test("an incomplete preview still asks before deleting", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-incomplete-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");
  const seen: unknown[] = [];

  const summary = await applyDiffs(rootDir, "a.txt\ndelete\n", {
    shouldPreview: () => true,
    preview: async () => "incomplete",
    confirmDestructive: async (operations) => {
      seen.push(...operations);
      return true;
    },
  });

  assert.deepEqual(seen, [{ kind: "delete", path: "a.txt" }]);
  assert.equal(summary.deleted, 1);
});

test("an unknown preview outcome fails closed", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-bogus-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
        {
          shouldPreview: () => true,
          preview: async () => "bogus" as any,
        },
      ),
    /Cancelled: nothing was applied\./,
  );
});

test("cancelling a destructive preview deletes nothing", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-del-cancel-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\ndelete\n", {
        shouldPreview: () => true,
        preview: async () => "cancel",
        confirmDestructive: async () => {
          throw new Error("the destructive dialog must not run");
        },
      }),
    /Cancelled: nothing was applied\./,
  );

  assert.equal(await fs.readFile(filePath, "utf8"), "keep\n");
});

test("a delete target changed during the preview is refused", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-del-race-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "keep\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(rootDir, "a.txt\ndelete\n", {
        shouldPreview: () => true,
        preview: async () => {
          await fs.writeFile(filePath, "changed\n", "utf8");
          return "apply";
        },
        confirmDestructive: async () => true,
      }),
    /Files changed while the confirmation was open: delete a\.txt\./,
  );

  assert.equal(await fs.readFile(filePath, "utf8"), "changed\n");
});

test("a file changed while the preview is open is not overwritten", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-prev-race-"),
  );
  const filePath = path.join(rootDir, "a.txt");
  await fs.writeFile(filePath, "one\n", "utf8");

  await assert.rejects(
    () =>
      applyDiffs(
        rootDir,
        "a.txt\n<<<<<<< SEARCH\none\n=======\ntwo\n>>>>>>> REPLACE\n",
        {
          shouldPreview: () => true,
          preview: async () => {
            await fs.writeFile(filePath, "edited elsewhere\n", "utf8");
            return "apply";
          },
        },
      ),
    /Files changed while the diff was being prepared: a\.txt\. Nothing was applied\./,
  );

  assert.equal(await fs.readFile(filePath, "utf8"), "edited elsewhere\n");
});
