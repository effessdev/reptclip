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
 * .git/info/exclude, worktrees and core.ignorecase parsing.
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

test("E14 honours .git/info/exclude exactly like git", async (t) => {
  const root = await makeRoot("reptclip-e14-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await fs.mkdir(path.join(root, ".git", "info"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".git", "info", "exclude"),
    "secrets.local\n",
    "utf8",
  );
  await writeFile(root, "secrets.local", "TOKEN=1\n");
  await writeFile(root, "keep.txt", "keep\n");

  const guard = createEmbeddingGuard(root);
  const listed = await collectNonIgnoredFiles(root);
  for (const rel of ["secrets.local", "keep.txt"]) {
    const gitSaysIgnored = gitIgnored(root, rel);
    const verdict = await guard(rel);
    assert.equal(
      !verdict.ok,
      gitSaysIgnored,
      `${rel}: guard refused=${!verdict.ok}, git ignored=${gitSaysIgnored}`,
    );
    assert.equal(listed.includes(rel), !gitSaysIgnored);
  }

  await assert.rejects(
    () => applyWriteBlocks(root, block("secrets.local", "TOKEN=1", "TOKEN=2")),
    /gitignore/i,
  );
  assert.equal(
    await fs.readFile(path.join(root, "secrets.local"), "utf8"),
    "TOKEN=1\n",
  );

  // A .gitignore negation outranks info/exclude, in git and here alike.
  await writeFile(root, ".gitignore", "!secrets.local\n");
  assert.equal(
    await createEmbeddingGuard(root)("secrets.local").then((v) => v.ok),
    true,
  );
  assert.equal(gitIgnored(root, "secrets.local"), false);
  assert.equal(
    (await collectNonIgnoredFiles(root)).includes("secrets.local"),
    true,
  );
});

test("E14 follows core.ignorecase instead of always matching case-insensitively", async (t) => {
  const root = await makeRoot("reptclip-e14-case-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await writeFile(root, ".gitignore", "*.LOG\n");
  await writeFile(root, "app.log", "x\n");

  execFileSync("git", ["config", "core.ignorecase", "true"], { cwd: root });
  assert.equal(gitIgnored(root, "app.log"), true);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    false,
    "core.ignorecase=true must hide app.log from a *.LOG rule, like git",
  );

  execFileSync("git", ["config", "core.ignorecase", "false"], { cwd: root });
  assert.equal(gitIgnored(root, "app.log"), false);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    true,
    "core.ignorecase=false must keep app.log readable, like git",
  );
});

test("E24 accepts git's bool spelling of core.ignorecase", async (t) => {
  const root = await makeRoot("reptclip-e24-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["config", "core.ignorecase", "1"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await writeFile(root, ".gitignore", "*.LOG\n");
  await writeFile(root, "app.log", "x\n");

  assert.equal(gitIgnored(root, "app.log"), true);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    false,
  );

  // `0` is false in git; the old parser only knew `true`/`false` and fell back
  // to the volume probe, which is `true` on Windows and macOS.
  execFileSync("git", ["config", "core.ignorecase", "0"], { cwd: root });
  assert.equal(gitIgnored(root, "app.log"), false);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    true,
  );

  // Only `[core]` owns this key: a same-named key in another section must not
  // override it.
  execFileSync("git", ["config", "core.ignorecase", "true"], { cwd: root });
  execFileSync("git", ["config", "alias.ignorecase", "false"], {
    cwd: root,
  });
  assert.equal(gitIgnored(root, "app.log"), true);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    false,
  );
});

test("E30 reads a git config value with an inline comment", async (t) => {
  const root = await makeRoot("reptclip-e30-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  await fs.writeFile(
    path.join(root, ".git", "config"),
    "[core]\n\trepositoryformatversion = 0\n\tignorecase = false ; comment\n",
    "utf8",
  );
  await writeFile(root, ".gitignore", "*.LOG\n");
  await writeFile(root, "app.log", "x\n");

  assert.equal(gitIgnored(root, "app.log"), false);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    true,
  );
});

test("E15 resolves info/exclude through a linked worktree's gitdir/commondir", async () => {
  const root = await makeRoot("reptclip-e15-root-");
  const commonDir = await makeRoot("reptclip-e15-common-");
  await writeFile(commonDir, "info/exclude", "wt-secret.txt\n");
  const worktreeGitDir = path.join(commonDir, "worktrees", "wt1");
  await fs.mkdir(worktreeGitDir, { recursive: true });
  await fs.writeFile(path.join(worktreeGitDir, "commondir"), "../..\n", "utf8");
  await fs.writeFile(
    path.join(root, ".git"),
    `gitdir: ${worktreeGitDir}\n`,
    "utf8",
  );
  await writeFile(root, "wt-secret.txt", "s\n");

  const verdict = await createEmbeddingGuard(root)("wt-secret.txt");
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? "", /ignored/i);
});

test("E36 reads an explicit empty core.ignorecase as false", async (t) => {
  const root = await makeRoot("reptclip-e36-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  // `git config` normalises an empty value away, so write the file by hand.
  const config = path.join(root, ".git", "config");
  const base = await fs.readFile(config, "utf8");
  await fs.writeFile(config, `${base}\n[core]\n\tignorecase =\n`, "utf8");
  await writeFile(root, ".gitignore", "*.LOG\n");
  await writeFile(root, "app.log", "x\n");

  // git: a bare key means true, `key =` means false. The parser read both as
  // true, which hid app.log on a case-sensitive volume.
  assert.equal(gitIgnored(root, "app.log"), false);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    true,
  );
});

test("E37 reads a quoted core.ignorecase value", async (t) => {
  const root = await makeRoot("reptclip-e37-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  const config = path.join(root, ".git", "config");
  const base = await fs.readFile(config, "utf8");
  await writeFile(root, ".gitignore", "*.LOG\n");
  await writeFile(root, "app.log", "x\n");

  // Both spellings, so the test fails on either kind of volume: a parser that
  // keeps the quotes falls back to the volume probe and gets one of them wrong.
  for (const [written, hidden] of [
    ["true", true],
    ["false", false],
  ] as const) {
    await fs.writeFile(
      config,
      `${base}\n[core]\n\tignorecase = "${written}"\n`,
      "utf8",
    );
    assert.equal(gitIgnored(root, "app.log"), hidden, written);
    assert.equal(
      await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
      !hidden,
      written,
    );
  }
});

test("E38 reads a commented header and does not leak a subsection", async (t) => {
  const root = await makeRoot("reptclip-e38-");
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
  } catch {
    t.skip("git is not available in this environment");
    return;
  }
  const config = path.join(root, ".git", "config");
  const base = await fs.readFile(config, "utf8");
  await writeFile(root, ".gitignore", "*.LOG\n");
  await writeFile(root, "app.log", "x\n");

  // A comment after the header is legal, and the assignment still belongs to
  // [core]; the previous parser dropped both and fell back to the probe.
  await fs.writeFile(
    config,
    `${base}\n[core] # settings\n\tignorecase = false\n`,
    "utf8",
  );
  assert.equal(gitIgnored(root, "app.log"), false);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    true,
  );

  // `[core "x"]` is the section core.x. It must not leave [core] active, or an
  // unrelated assignment would be read as core.ignorecase.
  await fs.writeFile(
    config,
    `${base}\n[core]\n\tignorecase = false\n[core "x"]\n\tignorecase = true\n`,
    "utf8",
  );
  assert.equal(gitIgnored(root, "app.log"), false);
  assert.equal(
    await createEmbeddingGuard(root)("app.log").then((v) => v.ok),
    true,
  );
});
