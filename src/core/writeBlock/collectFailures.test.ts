// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

// TODO: Remove the `applyWriteBlocks as applyDiffs` and `formatWriteBlock as formatDiffBlock` aliases and update all `applyDiffs` / `formatDiffBlock` calls and test names in this file to `applyWriteBlocks` / `formatWriteBlock`.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

/**
 * Covers `ApplyOptions.collectFailures`: content-level errors (a bad SEARCH,
 * a delete/move/clear on a missing or conflicting file) are skipped and
 * reported instead of aborting the whole apply, while workspace-safety and
 * confirmation failures are unaffected and still abort everything.
 */

const originalLoad = (Module as any)._load;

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
      return {
        uri,
        lineCount: content.split(/\r?\n/).length,
        version: 1,
        save: async () => true,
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

const { applyWriteBlocks: applyDiffs } =
  require("./index") as typeof import("./index");
const { formatWriteBlock: formatDiffBlock } =
  require("./parser") as typeof import("./parser");

test("a bad SEARCH block is skipped and reported while other blocks still apply", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-cf-mix-"));
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");
  await fs.writeFile(path.join(rootDir, "b.txt"), "x\n", "utf8");

  const diff = [
    "a.txt",
    "<<<<<<< SEARCH",
    "one",
    "=======",
    "two",
    ">>>>>>> REPLACE",
    "",
    "b.txt",
    "<<<<<<< SEARCH",
    "not-there",
    "=======",
    "replaced",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");

  const result = await applyDiffs(rootDir, diff, { collectFailures: true });

  assert.equal(result.modified, 1);
  assert.equal(result.created, 0);
  assert.equal(result.deleted, 0);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].file, "b.txt");
  assert.match(
    result.failed[0].message,
    /No match found for the SEARCH block in b\.txt\./,
  );
  assert.equal(
    result.failed[0].raw,
    [
      "b.txt",
      "<<<<<<< SEARCH",
      "not-there",
      "=======",
      "replaced",
      ">>>>>>> REPLACE",
    ].join("\n"),
  );
  assert.equal(await fs.readFile(path.join(rootDir, "a.txt"), "utf8"), "two\n");
  assert.equal(await fs.readFile(path.join(rootDir, "b.txt"), "utf8"), "x\n");
});

test("without collectFailures, a bad SEARCH block still aborts the whole apply", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-cf-default-"),
  );
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");
  await fs.writeFile(path.join(rootDir, "b.txt"), "x\n", "utf8");

  const diff = [
    "a.txt",
    "<<<<<<< SEARCH",
    "one",
    "=======",
    "two",
    ">>>>>>> REPLACE",
    "",
    "b.txt",
    "<<<<<<< SEARCH",
    "not-there",
    "=======",
    "replaced",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");

  await assert.rejects(
    () => applyDiffs(rootDir, diff),
    /No match found for the SEARCH block in b\.txt\./,
  );
  assert.equal(await fs.readFile(path.join(rootDir, "a.txt"), "utf8"), "one\n");
});

test("a block where every command fails throws instead of applying nothing silently", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-cf-all-"));
  await fs.writeFile(path.join(rootDir, "a.txt"), "one\n", "utf8");
  await fs.writeFile(path.join(rootDir, "b.txt"), "x\n", "utf8");

  const diff = [
    "a.txt",
    "<<<<<<< SEARCH",
    "missing-a",
    "=======",
    "new-a",
    ">>>>>>> REPLACE",
    "",
    "b.txt",
    "<<<<<<< SEARCH",
    "missing-b",
    "=======",
    "new-b",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  let previewCalls = 0;

  // With nothing left to apply, this is indistinguishable from a single bad
  // command and is reported the same way: a thrown, whole-block failure,
  // never a preview of zero changes.
  await assert.rejects(
    () =>
      applyDiffs(rootDir, diff, {
        collectFailures: true,
        shouldPreview: () => {
          previewCalls += 1;
          return true;
        },
        preview: async () => "apply",
      }),
    /No match found for the SEARCH block in a\.txt\.[\s\S]*No match found for the SEARCH block in b\.txt\./,
  );

  assert.equal(previewCalls, 0);
  assert.equal(await fs.readFile(path.join(rootDir, "a.txt"), "utf8"), "one\n");
  assert.equal(await fs.readFile(path.join(rootDir, "b.txt"), "utf8"), "x\n");
});

test("a failed delete is excluded from the destructive confirmation", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-cf-destructive-"),
  );
  await fs.writeFile(path.join(rootDir, "b.txt"), "keep\n", "utf8");
  const seen: unknown[] = [];

  const diff = ["a.txt", "delete", "", "b.txt", "delete", ""].join("\n");

  const result = await applyDiffs(rootDir, diff, {
    collectFailures: true,
    confirmDestructive: async (operations) => {
      seen.push(...operations);
      return true;
    },
  });

  assert.deepEqual(seen, [{ kind: "delete", path: "b.txt" }]);
  assert.equal(result.deleted, 1);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].file, "a.txt");
  assert.match(
    result.failed[0].message,
    /Cannot delete a\.txt: the file does not exist\./,
  );
  assert.equal(
    await fs
      .access(path.join(rootDir, "b.txt"))
      .then(() => true)
      .catch(() => false),
    false,
  );
});

test("formatDiffBlock reconstructs each command kind verbatim", () => {
  assert.equal(
    formatDiffBlock({
      file: "a.txt",
      search: "old",
      replace: "new",
    }),
    [
      "a.txt",
      "<<<<<<< SEARCH",
      "old",
      "=======",
      "new",
      ">>>>>>> REPLACE",
    ].join("\n"),
  );
  assert.equal(
    formatDiffBlock({ file: "a.txt", search: "", replace: "", kind: "delete" }),
    "a.txt\ndelete",
  );
  assert.equal(
    formatDiffBlock({ file: "a.txt", search: "", replace: "", kind: "clear" }),
    "a.txt\nclear",
  );
  assert.equal(
    formatDiffBlock({
      file: "a.txt",
      search: "",
      replace: "",
      kind: "move",
      destination: "b.txt",
    }),
    "a.txt\nto\nb.txt",
  );
});
