// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import Module from "node:module";

// `applyDiffs` imports vscode; the scanner does not, but both live in one
// module graph here.
const originalLoad = (Module as any)._load;
const fakeVscode = {
  Uri: {
    file: (absPath: string) => ({
      fsPath: absPath,
      path: absPath,
      toString: () => absPath,
    }),
  },
  workspace: {
    async applyEdit() {
      return true;
    },
    async openTextDocument() {
      return { save: async () => true };
    },
  },
  window: {
    async showTextDocument() {
      return undefined;
    },
  },
  // `applyDiffs` builds a WorkspaceEdit when it reaches the write phase. The
  // stubs let a write attempt run to completion, so the reads-only test fails
  // on "it was allowed", not on a missing class.
  Position: class {
    constructor(
      public line: number,
      public character: number,
    ) {}
  },
  Range: class {
    constructor(
      public start: unknown,
      public end: unknown,
    ) {}
  },
  WorkspaceEdit: class {
    replace(): void {}
    insert(): void {}
    createFile(): void {}
    deleteFile(): void {}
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

const { collectNonIgnoredFiles, createEmbeddingGuard } =
  require("./gitignoreScanner") as typeof import("./gitignoreScanner");
const { applyDiffs } =
  require("./diffApplier") as typeof import("./diffApplier");

const ON = { overrideGitignore: true };

async function makeRoot(prefix: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  return root;
}

async function put(root: string, rel: string, body: string): Promise<void> {
  const abs = path.join(root, ...rel.split("/"));
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, body, "utf8");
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
// Off by default: the README's safety promise stays true.
// ---------------------------------------------------------------------------

test("O1 without the setting a .reptclipignore negation cannot un-ignore git", async () => {
  const root = await makeRoot("reptclip-override-off-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");
  await put(root, ".env", "TOKEN=1\n");
  await put(root, "app.ts", "code\n");

  const listed = await collectNonIgnoredFiles(root);
  assert.deepEqual(listed, ["app.ts", ".reptclipignore", ".gitignore"].sort());
  assert.equal((await createEmbeddingGuard(root)(".env")).ok, false);

  // The same tree with the setting on proves the switch is what changes it.
  assert.equal((await createEmbeddingGuard(root, ON)(".env")).ok, true);
});

test("O2 a deeper .reptclipignore negation wins over a shallower git rule", async () => {
  const root = await makeRoot("reptclip-override-deeper-");
  await put(root, ".gitignore", "*.log\n");
  await put(root, "nested/.reptclipignore", "!keep.log\n");
  await put(root, "nested/keep.log", "keep\n");
  await put(root, "nested/other.log", "drop\n");

  const off = await collectNonIgnoredFiles(root);
  assert.ok(!off.includes("nested/keep.log"), off.join(","));

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(on.includes("nested/keep.log"), on.join(","));
  assert.ok(!on.includes("nested/other.log"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("nested/keep.log")).ok,
    true,
  );
});

test("O3 a re-included directory carries its subtree", async () => {
  const root = await makeRoot("reptclip-override-dir-");
  await put(root, ".gitignore", "build/\n");
  await put(root, ".reptclipignore", "!build/\n");
  await put(root, "build/app.txt", "built\n");

  const off = await collectNonIgnoredFiles(root);
  assert.ok(!off.includes("build/app.txt"), off.join(","));

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(on.includes("build/app.txt"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("build/app.txt")).ok,
    true,
  );
});

// ---------------------------------------------------------------------------
// What the override must NOT do.
// ---------------------------------------------------------------------------

test("O4 a negation cannot reach inside an excluded directory", async () => {
  const root = await makeRoot("reptclip-override-inside-");
  await put(root, ".gitignore", "secrets/\n");
  await put(root, ".reptclipignore", "!secrets/public.txt\n");
  await put(root, "secrets/public.txt", "still hidden\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(!on.includes("secrets/public.txt"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("secrets/public.txt")).ok,
    false,
  );
});

test("O5 a deeper git rule still beats a shallower negation", async () => {
  const root = await makeRoot("reptclip-override-depth-");
  await put(root, ".reptclipignore", "!secret.txt\n");
  await put(root, "nested/.gitignore", "secret.txt\n");
  await put(root, "nested/secret.txt", "git wins here\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(!on.includes("nested/secret.txt"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("nested/secret.txt")).ok,
    false,
  );
});

test("O6 .git stays excluded even with a negation that names it", async () => {
  const root = await makeRoot("reptclip-override-dotgit-");
  await put(root, ".reptclipignore", "!.git/config\n");
  await put(root, ".git/config", "[core]\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(!on.some((file) => file.startsWith(".git/")), on.join(","));
  assert.equal((await createEmbeddingGuard(root, ON)(".git/config")).ok, false);
});

test("O7 the override is reads only: a diff still cannot write a git-ignored file", async () => {
  const root = await makeRoot("reptclip-override-write-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");

  // The reader may see it…
  assert.equal((await createEmbeddingGuard(root, ON)(".env")).ok, true);
  // …but the apply path builds its guard without the option, so nothing is
  // written and the call rejects.
  await assert.rejects(
    () => applyDiffs(root, block(".env", "", "TOKEN=1")),
    /\.gitignore|ignored/i,
  );
});

// ---------------------------------------------------------------------------
// End to end through "More Context".
// ---------------------------------------------------------------------------

test("O8 moreContext reads an overridden file only when the setting is on", async () => {
  const root = await makeRoot("reptclip-override-more-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");
  await put(root, ".env", "API_KEY=secret\n");

  const { moreContext } =
    require("./moreContext") as typeof import("./moreContext");
  await assert.rejects(
    () => moreContext(root, "cat .env"),
    /\.gitignore|ignored/i,
  );
  const result = await moreContext(root, "cat .env", ON);
  assert.ok(result.markdown.includes("API_KEY=secret"), result.markdown);
});

test("O9 the override also applies to ignore files above the workspace", async () => {
  const repo = await makeRoot("reptclip-override-above-");
  await put(repo, ".gitignore", "*.log\n");
  await put(repo, ".reptclipignore", "!keep.log\n");
  await put(repo, "sub/keep.log", "keep\n");
  await put(repo, "sub/other.log", "drop\n");
  const workspace = path.join(repo, "sub");

  const off = await collectNonIgnoredFiles(workspace);
  assert.ok(!off.includes("keep.log"), off.join(","));

  const on = await collectNonIgnoredFiles(workspace, ON);
  assert.ok(on.includes("keep.log"), on.join(","));
  assert.ok(!on.includes("other.log"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(workspace, ON)("keep.log")).ok,
    true,
  );
});

// ---------------------------------------------------------------------------
// The application file keeps the last word: a git negation cannot undo it.
// ---------------------------------------------------------------------------

test("O10 a .gitignore negation cannot un-hide a file .reptclipignore excludes", async () => {
  const root = await makeRoot("reptclip-override-authority-");
  await put(root, ".reptclipignore", "*.secret\n");
  await put(root, "nested/.gitignore", "*.secret\n!a.secret\n");
  await put(root, "nested/a.secret", "PROTECTED\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(!on.includes("nested/a.secret"), on.join(","));

  const verdict = await createEmbeddingGuard(root, ON)("nested/a.secret");
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? "", /reptclipignore/, verdict.reason);
});

test("O11 a .gitignore negation cannot un-hide a directory .reptclipignore excludes", async () => {
  const root = await makeRoot("reptclip-override-authority-dir-");
  await put(root, ".reptclipignore", "private/\n");
  await put(root, "sub/.gitignore", "!private/\n");
  await put(root, "sub/private/x.txt", "PROTECTED\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(!on.includes("sub/private/x.txt"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("sub/private/x.txt")).ok,
    false,
  );
});

test("O14 a directory re-included without a trailing slash is searchable", async () => {
  const root = await makeRoot("reptclip-override-dir-noslash-");
  // `build` (no slash) excludes the directory exactly like `build/` does.
  await put(root, ".gitignore", "build\n");
  await put(root, ".reptclipignore", "!build/\n");
  await put(root, "build/x.txt", "text\n");

  const guard = createEmbeddingGuard(root, ON);
  assert.equal((await guard("build", { isDirectory: true })).ok, true);

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(on.includes("build/x.txt"), on.join(","));

  const { moreContext } =
    require("./moreContext") as typeof import("./moreContext");
  const result = await moreContext(root, 'grep -F "text" build', ON);
  assert.ok(result.markdown.includes("build/x.txt:1:text"), result.markdown);
});

test("O15 a sibling directory whose name starts with dots is not a parent", async () => {
  const root = await makeRoot("reptclip-override-dotdot-name-");
  await put(root, "nested/.gitignore", "*.log\n");
  await put(root, "nested/..cache/.reptclipignore", "!x.log\n");
  await put(root, "nested/..cache/x.log", "text\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(on.includes("nested/..cache/x.log"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("nested/..cache/x.log")).ok,
    true,
  );
});

test("O16 a pattern that starts with a space is kept", async () => {
  const root = await makeRoot("reptclip-override-leading-space-");
  await put(root, ".gitignore", " !\n");
  await put(root, " !", "secret\n");
  await put(root, "visible.txt", "text\n");

  const listed = await collectNonIgnoredFiles(root);
  assert.ok(!listed.includes(" !"), listed.join(","));
  assert.equal((await createEmbeddingGuard(root)(" !")).ok, false);
});

test("O13 a bare negation line is not a rule in either file", async () => {
  const root = await makeRoot("reptclip-override-bang-");
  // `ignore` would read these as "negate nothing", which matches every path.
  await put(root, ".gitignore", ".env\n!\n");
  await put(root, ".reptclipignore", "! \n");
  await put(root, ".env", "TOKEN=1\n");

  for (const options of [{}, ON]) {
    const listed = await collectNonIgnoredFiles(root, options);
    assert.ok(
      !listed.includes(".env"),
      `${JSON.stringify(options)}: ${listed.join(",")}`,
    );
    const verdict = await createEmbeddingGuard(root, options)(".env");
    assert.equal(verdict.ok, false, verdict.reason);
  }
});

test("O12 grep of a directory sees a file reclaimed by the override", async () => {
  const root = await makeRoot("reptclip-override-grep-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");
  await put(root, ".env", "API_KEY=secret\n");

  const { moreContext } =
    require("./moreContext") as typeof import("./moreContext");
  const off = await moreContext(root, 'grep --hidden -F "API_KEY" .');
  assert.ok(!off.markdown.includes("secret"), off.markdown);

  const on = await moreContext(root, 'grep --hidden -F "API_KEY" .', ON);
  assert.ok(on.markdown.includes(".env:1:API_KEY=secret"), on.markdown);
});

test("O17 a direct file exclusion survives a re-included directory", async () => {
  const root = await makeRoot("reptclip-override-direct-file-");
  await put(root, ".gitignore", "*.secret\n!bundle.secret/\n");
  await put(root, "bundle.secret/public.txt", "PUBLIC\n");
  await put(root, "bundle.secret/key.secret", "SECRET\n");

  const listed = await collectNonIgnoredFiles(root);
  assert.ok(listed.includes("bundle.secret/public.txt"), listed.join(","));
  assert.ok(!listed.includes("bundle.secret/key.secret"), listed.join(","));

  assert.equal(
    (await createEmbeddingGuard(root)("bundle.secret/public.txt")).ok,
    true,
  );
  assert.equal(
    (await createEmbeddingGuard(root)("bundle.secret/key.secret")).ok,
    false,
  );
});

test("O17b a non-matching file is rescued by the same re-included directory", async () => {
  const root = await makeRoot("reptclip-override-direct-file-");
  await put(root, ".gitignore", "*.secret\n!bundle.secret/\n");
  await put(root, "bundle.secret/notes.txt", "notes\n");

  const listed = await collectNonIgnoredFiles(root);
  assert.ok(listed.includes("bundle.secret/notes.txt"), listed.join(","));

  assert.equal(
    (await createEmbeddingGuard(root)("bundle.secret/notes.txt")).ok,
    true,
  );
});

test("O17c a directory-matching wildcard still excludes an unrelated nested directory", async () => {
  const root = await makeRoot("reptclip-override-direct-file-");
  await put(root, ".gitignore", "*.secret\n!bundle.secret/\n");
  await put(root, "bundle.secret/sub.secret/deep.txt", "deep\n");

  const listed = await collectNonIgnoredFiles(root);
  assert.ok(
    !listed.includes("bundle.secret/sub.secret/deep.txt"),
    listed.join(","),
  );

  assert.equal(
    (await createEmbeddingGuard(root)("bundle.secret/sub.secret/deep.txt")).ok,
    false,
  );
});

test("O17d a direct file exclusion survives through an intermediate directory", async () => {
  const root = await makeRoot("reptclip-override-direct-file-");
  await put(root, ".gitignore", "*.secret\n!bundle.secret/\n");
  await put(root, "bundle.secret/sub/key.secret", "SECRET\n");
  await put(root, "bundle.secret/sub/notes.txt", "notes\n");

  const listed = await collectNonIgnoredFiles(root);
  assert.ok(listed.includes("bundle.secret/sub/notes.txt"), listed.join(","));
  assert.ok(!listed.includes("bundle.secret/sub/key.secret"), listed.join(","));

  assert.equal(
    (await createEmbeddingGuard(root)("bundle.secret/sub/notes.txt")).ok,
    true,
  );
  assert.equal(
    (await createEmbeddingGuard(root)("bundle.secret/sub/key.secret")).ok,
    false,
  );
});

test("O15 a sibling directory whose name starts with dots is not a parent", async () => {
  const root = await makeRoot("reptclip-override-dotdot-name-");
  await put(root, "nested/.gitignore", "*.log\n");
  await put(root, "nested/..cache/.reptclipignore", "!x.log\n");
  await put(root, "nested/..cache/x.log", "text\n");

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(on.includes("nested/..cache/x.log"), on.join(","));
  assert.equal(
    (await createEmbeddingGuard(root, ON)("nested/..cache/x.log")).ok,
    true,
  );
});
