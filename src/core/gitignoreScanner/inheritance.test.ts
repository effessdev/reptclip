// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";
import { execFileSync } from "node:child_process";

/**
 * Rules inherited from above the workspace, including through links.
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

const { applyWriteBlocks } =
  require("../writeBlock") as typeof import("../writeBlock");
const { collectNonIgnoredFiles, createEmbeddingGuard } =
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
// E14 - git also ignores $GIT_COMMON_DIR/info/exclude; anything git hides must
// stay hidden from context and from diffs.
// ---------------------------------------------------------------------------

function gitIgnored(root: string, relPath: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", "--no-index", relPath], {
      cwd: root,
    });
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") {
      throw err;
    }
    return false;
  }
}

test("E22 inherits .gitignore files from above a subdirectory workspace", async (t) => {
  const repo = await makeRoot("reptclip-e22-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  const root = path.join(repo, "sub");
  await writeFile(repo, ".gitignore", "secret.txt\n");
  await writeFile(root, "secret.txt", "TOKEN=1\n");
  await writeFile(root, "keep.txt", "keep\n");

  const guard = createEmbeddingGuard(root);
  assert.equal((await guard("secret.txt")).ok, false);
  assert.equal(
    (await collectNonIgnoredFiles(root)).includes("secret.txt"),
    false,
  );
  await assert.rejects(
    () => applyWriteBlocks(root, block("secret.txt", "TOKEN=1", "TOKEN=2")),
    /gitignore/i,
  );

  // A negation in the parent .gitignore is anchored at the repository root and
  // still re-includes the file, exactly as git reports it.
  await writeFile(repo, ".gitignore", "secret.txt\n!/sub/secret.txt\n");
  assert.equal(
    await createEmbeddingGuard(root)("secret.txt").then((v) => v.ok),
    true,
  );
  assert.equal(gitIgnored(root, "secret.txt"), false);
});

test("E28 inherits rules when the workspace is reached through a link", async (t) => {
  const repo = await makeRoot("reptclip-e28-repo-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await writeFile(repo, ".gitignore", ".env\n");
  await writeFile(repo, "sub/.env", "TOKEN=1\n");
  const workspace = path.join(await makeRoot("reptclip-e28-ws-"), "linked");

  try {
    await fs.symlink(path.join(repo, "sub"), workspace, "junction");
  } catch {
    try {
      await fs.symlink(path.join(repo, "sub"), workspace);
    } catch {
      t.skip("cannot create a directory link in this environment");
      return;
    }
  }

  assert.equal(
    await createEmbeddingGuard(workspace)(".env").then((v) => v.ok),
    false,
  );
  await assert.rejects(
    () => applyWriteBlocks(workspace, block(".env", "TOKEN=1", "TOKEN=2")),
    /gitignore/i,
  );
});

test("E29 does not read rules from a symlinked .gitignore, as git does not", async (t) => {
  const root = await makeRoot("reptclip-e29-");
  await writeFile(root, "rules.inc", ".env\n");
  try {
    await fs.symlink(
      path.join(root, "rules.inc"),
      path.join(root, ".gitignore"),
    );
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }
  await writeFile(root, ".env", "TOKEN=1\n");

  assert.equal(
    await createEmbeddingGuard(root)(".env").then((v) => v.ok),
    true,
  );
  assert.equal((await collectNonIgnoredFiles(root)).includes(".env"), true);
});

test("E39 inherits rules for a workspace whose name starts with two dots", async (t) => {
  const repo = await makeRoot("reptclip-e39-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await writeFile(repo, ".gitignore", "*.log\n");
  const workspace = path.join(repo, "..workspace");
  await fs.mkdir(workspace);
  await writeFile(workspace, "app.log", "x\n");

  // `..workspace` only looks like a parent traversal; the rule still applies.
  assert.equal(gitIgnored(workspace, "app.log"), true);
  assert.equal(
    await createEmbeddingGuard(workspace)("app.log").then((v) => v.ok),
    false,
  );
  assert.deepEqual(await collectNonIgnoredFiles(workspace), []);
});

test("E40 treats a workspace folder excluded by an ancestor rule as empty", async (t) => {
  const repo = await makeRoot("reptclip-e40-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await writeFile(repo, ".gitignore", "/private/\n");
  const workspace = path.join(repo, "private");
  await fs.mkdir(workspace);
  await writeFile(workspace, ".gitignore", "!app.log\n");
  await writeFile(workspace, "app.log", "x\n");

  // git applies nothing from inside an excluded directory, so the negation in
  // private/.gitignore cannot rescue app.log.
  assert.equal(gitIgnored(workspace, "app.log"), true);
  assert.deepEqual(await collectNonIgnoredFiles(workspace), []);
  assert.equal(
    await createEmbeddingGuard(workspace)("app.log").then((v) => v.ok),
    false,
  );
});
