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
 * Line endings, parse errors and separator-like lines inside a diff.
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

const { applyWriteBlocks: applyDiffs } =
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

// ---------------------------------------------------------------------------
// E4 [M3] - inserted lines must follow the target file's line ending.
// ---------------------------------------------------------------------------

test("E4 keeps a CRLF file pure CRLF when the replacement has new lines", async () => {
  const root = await makeRoot("reptclip-e4-");
  const file = await writeFile(root, "a.txt", "alpha\r\nbeta\r\ngamma\r\n");

  const summary = await applyDiffs(
    root,
    block("a.txt", "beta", "BETA\nnew line"),
  );

  const content = await fs.readFile(file, "utf8");
  assert.equal(summary.fuzzy, 0);
  assert.equal(content, "alpha\r\nBETA\r\nnew line\r\ngamma\r\n");
  assert.equal(/[^\r]\n/.test(content), false, "no lone LF may remain");
});

test("E4 leaves an LF file on LF", async () => {
  const root = await makeRoot("reptclip-e4lf-");
  const file = await writeFile(root, "a.txt", "alpha\nbeta\n");

  await applyDiffs(root, block("a.txt", "beta", "BETA\nnew line"));

  assert.equal(await fs.readFile(file, "utf8"), "alpha\nBETA\nnew line\n");
});

// ---------------------------------------------------------------------------
// E5 [M4a] - a hijacked path must produce an actionable error.
// ---------------------------------------------------------------------------

test("E5 names the suspicious path and the format rule when the path is prose", async () => {
  const root = await makeRoot("reptclip-e5-");
  await writeFile(root, "a.txt", "one\ntwo\n");

  const diff = [
    block("a.txt", "one", "ONE"),
    "",
    "Now the second change:",
    "<<<<<<< SEARCH",
    "two",
    "=======",
    "TWO",
    ">>>>>>> REPLACE",
  ].join("\n");

  await assert.rejects(
    () => applyDiffs(root, diff),
    (error: Error) =>
      /Now the second change:/.test(error.message) &&
      /immediately before/.test(error.message),
  );
  assert.equal(
    await fs.readFile(path.join(root, "a.txt"), "utf8"),
    "one\ntwo\n",
  );
});

// ---------------------------------------------------------------------------
// E6 [M4b] - a swallowed "=======" separator must not apply silently.
// ---------------------------------------------------------------------------

test("E6 asks before applying a REPLACE that contains a separator-like line", async () => {
  const root = await makeRoot("reptclip-e6-");
  const file = await writeFile(root, "doc.md", "title\n=======\nbody\n");

  const diff = [
    "doc.md",
    "<<<<<<< SEARCH",
    "title",
    "=======",
    "body",
    "=======",
    "h2",
    "body",
    ">>>>>>> REPLACE",
  ].join("\n");

  await assert.rejects(
    () =>
      applyDiffs(root, diff, {
        confirmSuspiciousReplace: async () => false,
      }),
    /cancel|declin|abort|separator/i,
  );
  assert.equal(await fs.readFile(file, "utf8"), "title\n=======\nbody\n");

  await applyDiffs(root, diff, {
    confirmSuspiciousReplace: async () => true,
  });
  assert.notEqual(await fs.readFile(file, "utf8"), "title\n=======\nbody\n");
});

// NOTE: NTFS alternate-data-stream aliasing of .env (e.g. ".env::$DATA") is no
// longer specifically guarded now that .env has no special-cased protection;
// it is only refused if the literal path happens to match a .gitignore
// pattern. This is a known, accepted gap from moving to .gitignore-only
// enforcement (see conversation/design notes), not a regression to silently fix.

test("E6 detects a separator that is indented inside the REPLACE", async () => {
  const root = await makeRoot("reptclip-e6i-");
  const file = await writeFile(root, "doc.md", "A\n");

  const diff = [
    "doc.md",
    "<<<<<<< SEARCH",
    "A",
    "=======",
    "B",
    "   =======",
    "C",
    ">>>>>>> REPLACE",
  ].join("\n");

  await assert.rejects(
    () =>
      applyDiffs(root, diff, {
        confirmSuspiciousReplace: async () => false,
      }),
    /cancel|declin|abort|separator/i,
  );
  assert.equal(await fs.readFile(file, "utf8"), "A\n");
});
