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
 * Editor buffers are matched by identity and re-checked while a diff is prepared.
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

const { applyWriteBlocks: applyDiffs, findBufferOverride } =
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
// Post-merge review: buffer identity, directory re-includes, TOCTOU.
// ---------------------------------------------------------------------------

test("P1 matches a buffer by file identity, not by host platform", async () => {
  const root = await makeRoot("reptclip-p1-");
  const file = await writeFile(root, "a.ts", "disk\n");
  const differentlyCased = path.join(root, "A.TS");
  const sameFile = await fs
    .stat(differentlyCased)
    .then(() => true)
    .catch(() => false);
  const overrides = new Map([[file, "buffer"]]);

  assert.equal(
    await findBufferOverride(overrides, differentlyCased),
    sameFile ? "buffer" : undefined,
  );
  assert.equal(await findBufferOverride(overrides, file), "buffer");
  assert.equal(
    await findBufferOverride(
      new Map([["/definitely/missing/a.ts", "buffer"]]),
      differentlyCased,
    ),
    undefined,
  );
});

test("P3 aborts when a buffer changes while the diff is being prepared", async () => {
  const root = await makeRoot("reptclip-p3-");
  const file = await writeFile(root, "a.txt", "v1\n");

  await assert.rejects(
    () =>
      applyDiffs(root, block("a.txt", "v1", "v2"), {
        assertBuffersCurrent: () => {
          throw new Error("buffer changed while preparing");
        },
      }),
    /buffer changed/i,
  );
  assert.equal(await fs.readFile(file, "utf8"), "v1\n");
});

test("P3b re-checks buffers after documents are opened for the edit", async () => {
  const root = await makeRoot("reptclip-p3b-");
  await writeFile(root, "a.txt", "v1\n");
  let checks = 0;

  await applyDiffs(root, block("a.txt", "v1", "v2"), {
    assertBuffersCurrent: () => {
      checks += 1;
    },
  });

  assert.ok(checks >= 2, `expected a re-check before applyEdit, got ${checks}`);
});
