// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

// TODO: Remove the `applyWriteBlocks as applyDiffs` alias and update all `applyDiffs` calls in this file to `applyWriteBlocks`.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";
import { execFileSync } from "node:child_process";

/**
 * Edits, undo and deletes through hard links, and links swapped in while a diff is pending, are refused.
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
// E13 - .gitignore reached through an alias is still a .gitignore edit.
// ---------------------------------------------------------------------------
test("E13 refuses editing .gitignore through a hard link without confirmation", async (t) => {
  const root = await makeRoot("reptclip-e13-hard-");
  const gitignore = await writeFile(root, ".gitignore", ".env\n");
  const alias = path.join(root, "ignore-mirror");
  try {
    await fs.link(gitignore, alias);
  } catch {
    t.skip("hard links are not supported in this environment");
    return;
  }

  await assert.rejects(
    () => applyDiffs(root, block("ignore-mirror", ".env", "# gone")),
    /hard link/i,
  );
  assert.equal(await fs.readFile(gitignore, "utf8"), ".env\n");
});

test("E20 refuses an edit through a hard link to .git/config", async (t) => {
  const root = await makeRoot("reptclip-e20-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  const config = path.join(root, ".git", "config");
  const before = await fs.readFile(config, "utf8");
  try {
    await fs.link(config, path.join(root, "notese.txt"));
  } catch {
    t.skip("hard links are not supported in this environment");
    return;
  }

  await assert.rejects(
    () =>
      applyDiffs(
        root,
        block("notese.txt", "[core]", "[core]\n\thooksPath = .evil"),
      ),
    /hard link/i,
  );
  assert.equal(await fs.readFile(config, "utf8"), before);
});

test("E21 refuses an edit through a hard link to a gitignored file", async (t) => {
  const root = await makeRoot("reptclip-e21-");
  await writeFile(root, ".gitignore", ".env\n");
  await writeFile(root, ".env", "TOKEN=1\n");
  try {
    await fs.link(path.join(root, ".env"), path.join(root, "innocent.txt"));
  } catch {
    t.skip("hard links are not supported in this environment");
    return;
  }

  await assert.rejects(
    () => applyDiffs(root, block("innocent.txt", "TOKEN=1", "TOKEN=PWNED")),
    /hard link/i,
  );
  assert.equal(await fs.readFile(path.join(root, ".env"), "utf8"), "TOKEN=1\n");
});

test("E31 refuses a write when a directory becomes a link while the diff is pending", async (t) => {
  const root = await makeRoot("reptclip-e31-");
  const outside = await makeRoot("reptclip-e31-out-");
  await fs.mkdir(path.join(root, "sub"));

  let swapped = false;
  await assert.rejects(
    () =>
      applyDiffs(root, block("sub/new.txt", "", "escaped"), {
        // Stand-in for another process swapping the directory between the
        // path check and the workspace edit.
        assertBuffersCurrent: () => {
          if (swapped) {
            return;
          }
          swapped = true;
          const fsSync = require("node:fs");
          fsSync.rmSync(path.join(root, "sub"), {
            recursive: true,
            force: true,
          });
          fsSync.symlinkSync(outside, path.join(root, "sub"), "junction");
        },
      }),
    /outside|escape|resolves/i,
  );
  assert.equal(swapped, true, "the swap must have run");
  assert.equal(await exists(path.join(outside, "new.txt")), false);
});

test("E26 refuses undo when the file became a hard link after the apply", async (t) => {
  const root = await makeRoot("reptclip-e26-");
  const file = await writeFile(root, "notes.txt", "v1\n");
  const applied = await applyDiffs(root, block("notes.txt", "v1", "v2"));
  assert.equal(await fs.readFile(file, "utf8"), "v2\n");

  const secret = await writeFile(root, "secrets.env", "TOKEN=secret\n");
  await fs.rm(file);
  try {
    await fs.link(secret, file);
  } catch {
    t.skip("hard links are not supported in this environment");
    return;
  }

  await assert.rejects(
    () =>
      applySnapshot(root, applied.checkpoint.files, "undo", {
        confirmConflict: async () => true,
      }),
    /hard link/i,
  );
  assert.equal(await fs.readFile(secret, "utf8"), "TOKEN=secret\n");
});

test("E27 refuses undo after a hard link appears while the diff is pending", async (t) => {
  const root = await makeRoot("reptclip-e27-");
  const file = await writeFile(root, "notes.txt", "v1\n");
  const secret = await writeFile(root, "secrets.env", "TOKEN=secret\n");

  let linked = false;
  await assert.rejects(
    () =>
      applyDiffs(root, block("notes.txt", "v1", "v2"), {
        // Stand-in for a concurrent process (dedup tool, backup, attacker) that
        // replaces the path after planning but before the write.
        assertBuffersCurrent: () => {
          if (linked) {
            return;
          }
          linked = true;
          const fsSync = require("node:fs");
          fsSync.rmSync(file);
          fsSync.linkSync(secret, file);
        },
      }),
    /hard link/i,
  );
  assert.equal(linked, true, "the hook must have run");
  assert.equal(await fs.readFile(secret, "utf8"), "TOKEN=secret\n");
});

test("E33 refuses a deletion whose directory was swapped for an outside junction", async (t) => {
  const root = await makeRoot("reptclip-e33-");
  const outside = await makeRoot("reptclip-e33-outside-");
  const dir = path.join(root, "sub");
  await fs.mkdir(dir, { recursive: true });
  await writeFile(root, "sub/created.txt", "changed\n");
  await writeFile(outside, "created.txt", "outside\n");

  // Undo of a create is a delete plan: the file is in the checkpoint's
  // "after" state only, so the target is undefined.
  const files = [
    { relPath: "sub/created.txt", before: undefined, after: "x\n" },
  ];

  await assert.rejects(
    () =>
      applySnapshot(root, files as never, "undo", {
        confirmConflict: async () => {
          await fs.rm(dir, { recursive: true, force: true });
          await fs.symlink(
            outside,
            dir,
            process.platform === "win32" ? "junction" : "dir",
          );
          return true;
        },
      }),
    /escapes the workspace/i,
  );
  assert.equal(
    await fs.readFile(path.join(outside, "created.txt"), "utf8"),
    "outside\n",
  );
});

test("E34 refuses when an allowed file becomes a link to an ignored one", async (t) => {
  const root = await makeRoot("reptclip-e34-");
  await writeFile(root, ".gitignore", ".env\n");
  const secret = await writeFile(root, ".env", "TOKEN=1\n");
  await writeFile(root, "notes.txt", "changed\n");

  const probe = path.join(root, "probe-link");
  try {
    await fs.symlink(secret, probe, "file");
    await fs.rm(probe, { force: true });
  } catch {
    t.skip("this environment cannot create file links");
    return;
  }

  const files = [{ relPath: "notes.txt", before: "old\n", after: "x\n" }];

  await assert.rejects(
    () =>
      applySnapshot(root, files as never, "undo", {
        confirmConflict: async () => {
          await fs.rm(path.join(root, "notes.txt"));
          await fs.symlink(secret, path.join(root, "notes.txt"), "file");
          return true;
        },
      }),
    /ignor/i,
  );
  assert.equal(await fs.readFile(secret, "utf8"), "TOKEN=1\n");
});

test("E32 deletes and moves one name of a hard link without touching the other", async (t) => {
  const root = await makeRoot("reptclip-e32-");
  await writeFile(root, ".gitignore", ".env\n");
  const secret = await writeFile(root, ".env", "TOKEN=1\n");
  const alias = path.join(root, "innocent.txt");
  try {
    await fs.link(secret, alias);
  } catch {
    t.skip("hard links are not supported in this environment");
    return;
  }

  // Deleting one name leaves the file under the other one: not a content write.
  const deleted = await applyDiffs(root, "innocent.txt\ndelete", {
    confirmDestructive: async () => true,
  });
  assert.equal(deleted.deleted, 1);
  assert.equal(await exists(alias), false);
  assert.equal(await fs.readFile(secret, "utf8"), "TOKEN=1\n");

  // A move is create + delete for the same reason.
  await fs.link(secret, alias);
  const moved = await applyDiffs(root, "innocent.txt\nto\nmoved.txt", {
    confirmDestructive: async () => true,
  });
  assert.equal(moved.created, 1);
  assert.equal(moved.deleted, 1);
  assert.equal(
    await fs.readFile(path.join(root, "moved.txt"), "utf8"),
    "TOKEN=1\n",
  );
  assert.equal(await fs.readFile(secret, "utf8"), "TOKEN=1\n");
});
