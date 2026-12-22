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
 * Writes through links, to gitignored paths, under .git, and through NTFS stream aliases are refused.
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
// E12 - an NTFS alternate-data-stream alias must not bypass .gitignore.
// ---------------------------------------------------------------------------

// NTFS alternate data streams exist only on Windows; on POSIX `a::$DATA` is a
// separate file name, so these cases cannot be exercised there.
const adsTest = process.platform === "win32" ? test : test.skip;

// ---------------------------------------------------------------------------
// E1 [C1] - a link inside the workspace must not become a write outside it.
// ---------------------------------------------------------------------------

test("E1 refuses to write through a directory link that leaves the workspace", async (t) => {
  const root = await makeRoot("reptclip-e1-root-");
  const outside = await makeRoot("reptclip-e1-outside-");
  const linkPath = path.join(root, "linked");

  let linked = true;
  try {
    await fs.symlink(outside, linkPath, "junction");
  } catch {
    try {
      await fs.symlink(outside, linkPath);
    } catch {
      linked = false;
    }
  }
  if (!linked) {
    t.skip("cannot create a directory link in this environment");
    return;
  }

  await assert.rejects(
    () => applyDiffs(root, block("linked/pwned.txt", "", "owned")),
    /escapes the workspace/,
  );
  assert.equal(await exists(path.join(outside, "pwned.txt")), false);
});

test("E1 refuses to follow a file link that points outside the workspace", async (t) => {
  const root = await makeRoot("reptclip-e1f-root-");
  const outside = await makeRoot("reptclip-e1f-outside-");
  await writeFile(outside, "secret.txt", "OUTSIDE-SECRET\n");
  const linkPath = path.join(root, "secret.txt");

  try {
    await fs.symlink(path.join(outside, "secret.txt"), linkPath, "file");
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }

  await assert.rejects(
    () => applyDiffs(root, block("secret.txt", "OUTSIDE-SECRET", "PWNED")),
    /escapes the workspace/,
  );
  assert.equal(
    await fs.readFile(path.join(outside, "secret.txt"), "utf8"),
    "OUTSIDE-SECRET\n",
  );
});

// ---------------------------------------------------------------------------
// E2 [C2] - the write path must honour the same protected paths as the read path.
// ---------------------------------------------------------------------------

test("E2 refuses to write a gitignored .env and anything under .git", async () => {
  const root = await makeRoot("reptclip-e2-");
  await writeFile(root, ".gitignore", ".env\n");
  await writeFile(root, ".env", "TOKEN=1\n");
  await writeFile(root, ".git/hooks/pre-commit", "#!/bin/sh\n");

  const diff = [
    block(".env", "TOKEN=1", "TOKEN=2"),
    block(".git/hooks/pre-commit", "", "#!/bin/sh\necho pwned\n"),
  ].join("\n");

  await assert.rejects(() => applyDiffs(root, diff), /gitignore|\.git/i);
  assert.equal(await fs.readFile(path.join(root, ".env"), "utf8"), "TOKEN=1\n");
  assert.equal(
    await fs.readFile(path.join(root, ".git/hooks/pre-commit"), "utf8"),
    "#!/bin/sh\n",
  );

  // The read-side guard already rejects both paths; that must not change.
  const guard = createEmbeddingGuard(root);
  assert.equal((await guard(".env")).ok, false);
  assert.equal((await guard(".git/hooks/pre-commit")).ok, false);
});

test("E2 allows writing .env when it is not gitignored", async () => {
  const root = await makeRoot("reptclip-e2y-");
  await writeFile(root, ".env", "TOKEN=1\n");
  const diff = block(".env", "TOKEN=1", "TOKEN=2");

  const result = await applyDiffs(root, diff);
  assert.equal(result.modified, 1);
  assert.equal(await fs.readFile(path.join(root, ".env"), "utf8"), "TOKEN=2\n");
});

test("E1 refuses a dangling link instead of walking past it", async (t) => {
  const root = await makeRoot("reptclip-e1d-");
  const outside = await makeRoot("reptclip-e1d-outside-");
  const linkPath = path.join(root, "report.txt");

  try {
    await fs.symlink(path.join(outside, "missing.txt"), linkPath, "file");
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }

  await assert.rejects(
    () => applyDiffs(root, block("report.txt", "", "owned")),
    /dangling link|escapes the workspace/,
  );
  assert.equal(await exists(path.join(outside, "missing.txt")), false);
});

test("E2 refuses .git reached through an in-workspace link", async (t) => {
  const root = await makeRoot("reptclip-e2l-");
  await writeFile(root, ".git/hooks/pre-commit", "#!/bin/sh\n");
  const linkPath = path.join(root, "gitlink");

  let linked = true;
  try {
    await fs.symlink(path.join(root, ".git"), linkPath, "junction");
  } catch {
    try {
      await fs.symlink(path.join(root, ".git"), linkPath);
    } catch {
      linked = false;
    }
  }
  if (!linked) {
    t.skip("cannot create a directory link in this environment");
    return;
  }

  await assert.rejects(
    () =>
      applyDiffs(
        root,
        block("gitlink/hooks/pre-commit", "#!/bin/sh", "#!/bin/sh\necho pwned"),
      ),
    /gitignore|\.git/i,
  );
  assert.equal(
    await fs.readFile(path.join(root, ".git/hooks/pre-commit"), "utf8"),
    "#!/bin/sh\n",
  );
});

adsTest("E12 refuses writing a gitignored file via its ADS alias", async () => {
  const root = await makeRoot("reptclip-e12-");
  await writeFile(root, ".gitignore", ".env\n");
  await writeFile(root, ".env", "TOKEN=1\n");

  await assert.rejects(
    () => applyDiffs(root, block(".env::$DATA", "TOKEN=1", "TOKEN=2")),
    /gitignore/i,
  );
  assert.equal(await fs.readFile(path.join(root, ".env"), "utf8"), "TOKEN=1\n");
});

adsTest(
  "E12 refuses creating a new file at a gitignored path via its ADS alias",
  async () => {
    const root = await makeRoot("reptclip-e12-create-");
    await writeFile(root, ".gitignore", "secrets.json\n");

    await assert.rejects(
      () => applyDiffs(root, block("secrets.json::$DATA", "", "{}")),
      /gitignore/i,
    );
    assert.equal(
      await fs
        .access(path.join(root, "secrets.json"))
        .then(() => true)
        .catch(() => false),
      false,
    );
  },
);

adsTest(
  "E12 refuses deleting a gitignored file via its ADS alias",
  async () => {
    const root = await makeRoot("reptclip-e12-delete-");
    await writeFile(root, ".gitignore", ".env\n");
    await writeFile(root, ".env", "TOKEN=1\n");

    await assert.rejects(
      () => applyDiffs(root, ".env::$DATA\ndelete"),
      /gitignore/i,
    );
    assert.equal(
      await fs.readFile(path.join(root, ".env"), "utf8"),
      "TOKEN=1\n",
    );
  },
);

adsTest(
  "E12 refuses a move whose source or destination is a gitignored ADS alias",
  async () => {
    const root = await makeRoot("reptclip-e12-move-");
    await writeFile(root, ".gitignore", ".env\nsecrets.json\n");
    await writeFile(root, ".env", "TOKEN=1\n");
    await writeFile(root, "plain.txt", "hello\n");

    // Source is an ADS alias of a gitignored file.
    await assert.rejects(
      () => applyDiffs(root, ".env::$DATA\nto\nmoved.txt"),
      /gitignore/i,
    );
    assert.equal(
      await fs
        .access(path.join(root, "moved.txt"))
        .then(() => true)
        .catch(() => false),
      false,
    );

    // Destination is an ADS alias of a gitignored path.
    await assert.rejects(
      () => applyDiffs(root, "plain.txt\nto\nsecrets.json::$DATA"),
      /gitignore/i,
    );
    assert.equal(
      await fs.readFile(path.join(root, "plain.txt"), "utf8"),
      "hello\n",
    );
  },
);

adsTest(
  "E12 still allows writing an ungitignored file through an ADS-like path",
  async () => {
    const root = await makeRoot("reptclip-e12-allow-");
    const file = await writeFile(root, "notes.txt", "v1\n");

    const result = await applyDiffs(
      root,
      block("notes.txt::$DATA", "v1", "v2"),
    );
    assert.equal(result.modified, 1);
    assert.equal(await fs.readFile(file, "utf8"), "v2\n");
  },
);

adsTest(
  "E12 refuses editing .gitignore itself via its ADS alias without confirmation",
  async () => {
    const root = await makeRoot("reptclip-e12-gi-");
    await writeFile(root, ".gitignore", ".env\n");

    await assert.rejects(
      () => applyDiffs(root, block(".gitignore::$DATA", ".env", ".env\n*.log")),
      /gitignore/i,
    );
    assert.equal(
      await fs.readFile(path.join(root, ".gitignore"), "utf8"),
      ".env\n",
    );

    const result = await applyDiffs(
      root,
      block(".gitignore::$DATA", ".env", ".env\n*.log"),
      { confirmGitignoreEdits: async () => true },
    );
    assert.equal(result.modified, 1);
    assert.equal(
      await fs.readFile(path.join(root, ".gitignore"), "utf8"),
      ".env\n*.log\n",
    );
  },
);
