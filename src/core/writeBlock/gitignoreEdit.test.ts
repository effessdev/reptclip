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
 * Editing, creating, moving or deleting a .gitignore needs explicit confirmation.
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
const { createEmbeddingGuard } =
  require("../gitignoreScanner") as typeof import("../gitignoreScanner");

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
// E11 - modifying .gitignore itself must require explicit confirmation.
// ---------------------------------------------------------------------------

test("E11 refuses to edit .gitignore without an explicit confirmation", async () => {
  const root = await makeRoot("reptclip-e11-edit-");
  await writeFile(root, ".gitignore", ".env\n");

  await assert.rejects(
    () => applyDiffs(root, block(".gitignore", ".env", ".env\n*.log")),
    /gitignore/i,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    ".env\n",
  );
});

test("E11 applies a .gitignore edit only when the confirmation resolves true", async () => {
  const root = await makeRoot("reptclip-e11-edity-");
  await writeFile(root, ".gitignore", ".env\n");

  const result = await applyDiffs(
    root,
    block(".gitignore", ".env", ".env\n*.log"),
    {
      confirmGitignoreEdits: async (paths) =>
        paths.length === 1 && paths[0] === ".gitignore",
    },
  );
  assert.equal(result.modified, 1);
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    ".env\n*.log\n",
  );
});

test("E11 aborts a .gitignore edit without writing when confirmation is declined", async () => {
  const root = await makeRoot("reptclip-e11-editn-");
  await writeFile(root, ".gitignore", ".env\n");

  await assert.rejects(
    () =>
      applyDiffs(root, block(".gitignore", ".env", ".env\n*.log"), {
        confirmGitignoreEdits: async () => false,
      }),
    /cancel|declin|abort/i,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    ".env\n",
  );
});

test("E11 refuses creating a new .gitignore without confirmation", async () => {
  const root = await makeRoot("reptclip-e11-create-");

  await assert.rejects(
    () => applyDiffs(root, block("nested/.gitignore", "", "*.log\n")),
    /gitignore/i,
  );
  assert.equal(
    await fs
      .access(path.join(root, "nested/.gitignore"))
      .then(() => true)
      .catch(() => false),
    false,
  );
});

test("E11 refuses deleting .gitignore without confirmation", async () => {
  const root = await makeRoot("reptclip-e11-delete-");
  await writeFile(root, ".gitignore", ".env\n");

  await assert.rejects(
    () => applyDiffs(root, ".gitignore\ndelete"),
    /gitignore/i,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    ".env\n",
  );

  const result = await applyDiffs(root, ".gitignore\ndelete", {
    confirmGitignoreEdits: async () => true,
  });
  assert.equal(result.deleted, 1);
  assert.equal(
    await fs
      .access(path.join(root, ".gitignore"))
      .then(() => true)
      .catch(() => false),
    false,
  );
});

test("E11 refuses moving .gitignore away or onto a new path without confirmation", async () => {
  const root = await makeRoot("reptclip-e11-move-");
  await writeFile(root, ".gitignore", ".env\n");

  // Moving .gitignore away from its tracked location.
  await assert.rejects(
    () => applyDiffs(root, ".gitignore\nto\nold.gitignore.bak"),
    /gitignore/i,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".gitignore"), "utf8"),
    ".env\n",
  );

  // Moving some other file onto a new .gitignore destination.
  await writeFile(root, "staged-ignore.txt", "*.log\n");
  await assert.rejects(
    () => applyDiffs(root, "staged-ignore.txt\nto\nnested/.gitignore"),
    /gitignore/i,
  );
  assert.equal(
    await fs
      .access(path.join(root, "nested/.gitignore"))
      .then(() => true)
      .catch(() => false),
    false,
  );

  const result = await applyDiffs(
    root,
    "staged-ignore.txt\nto\nnested/.gitignore",
    { confirmGitignoreEdits: async () => true },
  );
  assert.equal(result.created, 1);
  assert.equal(result.deleted, 1);
  assert.equal(
    await fs.readFile(path.join(root, "nested/.gitignore"), "utf8"),
    "*.log\n",
  );
});

test("E11 does not require confirmation for reading .gitignore", async () => {
  const root = await makeRoot("reptclip-e11-read-");
  await writeFile(root, ".gitignore", ".env\n");

  const guard = createEmbeddingGuard(root);
  const verdict = await guard(".gitignore");
  assert.equal(verdict.ok, true);
});

test("E11 does not flag an ordinary file whose name merely contains 'gitignore'", async () => {
  const root = await makeRoot("reptclip-e11-notfile-");
  await writeFile(root, "my.gitignore.txt", "note\n");

  // No confirmGitignoreEdits supplied; this must succeed on its own, proving
  // the check is scoped to the exact basename ".gitignore".
  const result = await applyDiffs(
    root,
    block("my.gitignore.txt", "note", "updated note"),
  );
  assert.equal(result.modified, 1);
  assert.equal(
    await fs.readFile(path.join(root, "my.gitignore.txt"), "utf8"),
    "updated note\n",
  );
});

test("E13 refuses editing .gitignore through a symbolic link without confirmation", async (t) => {
  const root = await makeRoot("reptclip-e13-sym-");
  const gitignore = await writeFile(root, ".gitignore", ".env\n");
  try {
    await fs.symlink(gitignore, path.join(root, "ignore-link"));
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }

  await assert.rejects(
    () => applyDiffs(root, block("ignore-link", ".env", "# gone")),
    /gitignore/i,
  );
  assert.equal(await fs.readFile(gitignore, "utf8"), ".env\n");

  // The confirmation path still works through the alias.
  const confirmed = await applyDiffs(
    root,
    block("ignore-link", ".env", "# gone"),
    { confirmGitignoreEdits: async (paths) => paths.includes("ignore-link") },
  );
  assert.equal(confirmed.modified, 1);
});

test("E35 refuses editing a hard link to a .gitignore above the workspace", async (t) => {
  const repo = await makeRoot("reptclip-e35-");
  const source = await writeFile(repo, ".gitignore", ".env\n");
  const workspace = path.join(repo, "work");
  await fs.mkdir(workspace);
  const alias = path.join(workspace, "ignore-mirror");
  try {
    await fs.link(source, alias);
  } catch {
    t.skip("hard links are not supported in this environment");
    return;
  }

  // Two guards can claim this write: the hard-link rule (one inode, two names)
  // and the .gitignore confirmation (the alias is a .gitignore above the
  // workspace). Either refusal is correct, so accept either reason.
  await assert.rejects(
    () => applyDiffs(workspace, block("ignore-mirror", ".env", "# gone")),
    /gitignore|hard link/i,
  );
  assert.equal(await fs.readFile(source, "utf8"), ".env\n");
});
